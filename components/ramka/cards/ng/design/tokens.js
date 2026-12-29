// Ramka NG design tokens: the only place a colour or a size is written. Values follow the
// design system's Colour and Type tables (v12-unified, v13-modes); a theme changes tokens only.
//
// A look is a set of tokens for night (theme dark) and day (theme light): `sharp` (near black,
// cards a clear step lighter with a hairline and a soft top highlight), `editorial` (no card
// backgrounds on the grid: a deep ground, thin rules and space; sheets and controls keep a
// surface) and `warm` (tungsten greys for evenings next to lamp light). In every look coral
// (--alert) is attention and tungsten amber (--tungsten) is on; nothing else is amber.
//
// Card tokens: --card-bg is a grid card's background (--card the same, for pages written before
// the looks), --surface what sheets, toasts and option cards stand on, --card-tone the solid
// colour a veil over cover art fades to. --card-edge (hairline), --card-highlight (inner top
// light) and --card-shadow are joined into --shadow-card, a card's whole box-shadow.
// Charts: --chart-line (stroke width) and --chart-fill-opacity (the fill under a line) keep them
// calm, the numbers lead; --exceed-fill-opacity is the stronger fill where an air reading passes a
// limit (amber, coral), read from across the room. Segments: --seg-track, the chosen option --seg-selected-bg/-fg (the
// bright one). Chosen chips: --chip-chosen-bg/-fg/-edge, neutral. --art-empty: the tile shown
// where a player has no artwork.

const SHARP_NIGHT = {
  "--bg": "#0E0F11", "--card-bg": "#1A1B1F", "--surface": "#1A1B1F", "--card-tone": "#1A1B1F",
  "--chip": "#26282D", "--line": "rgba(255,255,255,.07)", "--divider": "rgba(255,255,255,.08)",
  "--text": "#F4F3EF", "--muted": "#B3B5BC", "--faint": "#868991",
  "--tungsten": "#FFB25B", "--alert": "#FF6B5F", "--raised": "#F2C14E", "--good": "#6FCF97",
  "--s1": "#6B97F0", "--s2": "#F5C542", "--s3": "#4FD1B5", "--out": "#8FD3FF",
  "--card-edge": "rgba(255,255,255,.07)", "--card-highlight": "rgba(255,255,255,.05)",
  "--card-shadow": "0 1px 2px rgba(0,0,0,.35), 0 10px 28px rgba(0,0,0,.30)",
  "--shadow-pop": "0 30px 80px rgba(0,0,0,.55)", "--shadow-ctl": "0 2px 8px rgba(0,0,0,.30)",
  "--current": "#26282D", "--shadow-current": "none",
  "--chart-line": "1.8px", "--chart-fill-opacity": ".10", "--exceed-fill-opacity": ".38",
  "--seg-track": "rgba(255,255,255,.06)", "--seg-selected-bg": "#F4F3EF", "--seg-selected-fg": "#111215",
  "--chip-chosen-bg": "rgba(255,255,255,.12)", "--chip-chosen-fg": "#F4F3EF", "--chip-chosen-edge": "rgba(255,255,255,.34)",
  "--art-empty": "linear-gradient(145deg, #2C2E35, #1C1D22)",
  "--on-photo": "#FFFFFF", "--scrim": "rgba(0,0,0,.55)", "--backdrop": "rgba(6,7,9,.55)",
};

const SHARP_DAY = {
  "--bg": "#EEF0F2", "--card-bg": "#FFFFFF", "--surface": "#FFFFFF", "--card-tone": "#FFFFFF",
  "--chip": "#EEF0F3", "--line": "rgba(20,22,30,.08)", "--divider": "rgba(0,0,0,.08)",
  "--text": "#16171A", "--muted": "#565A63", "--faint": "#71747C",
  "--tungsten": "#AF5F08", "--alert": "#D2392D", "--raised": "#9C6E00", "--good": "#1A8F51",
  "--s1": "#3B6FD6", "--s2": "#C99500", "--s3": "#1FA98C", "--out": "#4AA3E0",
  "--card-edge": "rgba(0,0,0,.06)", "--card-highlight": "rgba(255,255,255,0)",
  "--card-shadow": "0 1px 2px rgba(20,22,30,.05), 0 8px 22px rgba(20,22,30,.06)",
  "--shadow-pop": "0 30px 80px rgba(20,22,30,.25)", "--shadow-ctl": "0 2px 8px rgba(20,22,30,.12)",
  "--current": "#FFFFFF", "--shadow-current": "0 4px 14px rgba(20,22,30,.08)",
  "--chart-line": "1.8px", "--chart-fill-opacity": ".10", "--exceed-fill-opacity": ".38",
  "--seg-track": "rgba(20,22,30,.06)", "--seg-selected-bg": "#16171A", "--seg-selected-fg": "#FFFFFF",
  "--chip-chosen-bg": "rgba(22,23,26,.07)", "--chip-chosen-fg": "#16171A", "--chip-chosen-edge": "rgba(22,23,26,.55)",
  "--art-empty": "linear-gradient(145deg, #E4E7EB, #F3F4F6)",
  "--on-photo": "#FFFFFF", "--scrim": "rgba(0,0,0,.55)", "--backdrop": "rgba(238,240,242,.55)",
};

// Editorial: the grid's cards have no background, only a thin rule on top, so they have no radius
// either (--r-grid: 0) and the rules run edge to edge; sheets, controls and the photo keep --r-card.
const RULE = "linear-gradient(var(--divider), var(--divider)) top / 100% 1px no-repeat transparent";

const EDITORIAL_NIGHT = {
  "--bg": "#101113", "--card-bg": RULE, "--surface": "#1B1C20", "--card-tone": "#101113",
  "--chip": "#212227", "--line": "rgba(255,255,255,.07)", "--divider": "rgba(255,255,255,.11)",
  "--text": "#F4F3EF", "--muted": "#B5B6BC", "--faint": "#85878E",
  "--tungsten": "#FFB25B", "--alert": "#FF6B5F", "--raised": "#F2C14E", "--good": "#6FCF97",
  "--s1": "#6B97F0", "--s2": "#F5C542", "--s3": "#4FD1B5", "--out": "#8FD3FF",
  "--card-edge": "transparent", "--card-highlight": "transparent", "--card-shadow": "0 0 0 transparent",
  "--shadow-pop": "0 30px 80px rgba(0,0,0,.55)", "--shadow-ctl": "0 2px 8px rgba(0,0,0,.30)",
  "--current": "#212227", "--shadow-current": "none",
  "--chart-line": "1.6px", "--chart-fill-opacity": ".08", "--exceed-fill-opacity": ".38",
  "--seg-track": "rgba(255,255,255,.07)", "--seg-selected-bg": "#F4F3EF", "--seg-selected-fg": "#101113",
  "--chip-chosen-bg": "rgba(255,255,255,.10)", "--chip-chosen-fg": "#F4F3EF", "--chip-chosen-edge": "rgba(255,255,255,.40)",
  "--art-empty": "linear-gradient(145deg, #26272C, #17181B)",
  "--on-photo": "#FFFFFF", "--scrim": "rgba(0,0,0,.55)", "--backdrop": "rgba(8,9,10,.6)",
  "--gap": "22px", "--r-grid": "0",
};

const EDITORIAL_DAY = {
  "--bg": "#F4F3EF", "--card-bg": RULE, "--surface": "#FBFAF7", "--card-tone": "#F4F3EF",
  "--chip": "#E9E7E1", "--line": "rgba(20,20,20,.08)", "--divider": "rgba(20,20,20,.14)",
  "--text": "#141414", "--muted": "#55565A", "--faint": "#6E6F73",
  "--tungsten": "#A95B06", "--alert": "#CC3528", "--raised": "#946800", "--good": "#1A8A4E",
  "--s1": "#3B6FD6", "--s2": "#C99500", "--s3": "#1FA98C", "--out": "#3F95D2",
  "--card-edge": "transparent", "--card-highlight": "transparent", "--card-shadow": "0 0 0 transparent",
  "--shadow-pop": "0 30px 80px rgba(20,20,20,.22)", "--shadow-ctl": "0 2px 8px rgba(20,20,20,.10)",
  "--current": "#FBFAF7", "--shadow-current": "0 4px 14px rgba(20,20,20,.07)",
  "--chart-line": "1.6px", "--chart-fill-opacity": ".08", "--exceed-fill-opacity": ".38",
  "--seg-track": "rgba(20,20,20,.06)", "--seg-selected-bg": "#141414", "--seg-selected-fg": "#F4F3EF",
  "--chip-chosen-bg": "rgba(20,20,20,.06)", "--chip-chosen-fg": "#141414", "--chip-chosen-edge": "rgba(20,20,20,.55)",
  "--art-empty": "linear-gradient(145deg, #E6E3DC, #F1EFEA)",
  "--on-photo": "#FFFFFF", "--scrim": "rgba(0,0,0,.55)", "--backdrop": "rgba(244,243,239,.6)",
  "--gap": "22px", "--r-grid": "0",
};

const WARM_NIGHT = {
  "--bg": "#14110E", "--card-bg": "#211C17", "--surface": "#211C17", "--card-tone": "#211C17",
  "--chip": "#2D2720", "--line": "rgba(255,230,200,.07)", "--divider": "rgba(255,230,200,.09)",
  "--text": "#F3EDE4", "--muted": "#BDB2A3", "--faint": "#8F8577",
  "--tungsten": "#FFB25B", "--alert": "#FF6A5C", "--raised": "#F2C14E", "--good": "#7BCF96",
  "--s1": "#7C9CE0", "--s2": "#F0C04A", "--s3": "#5CCBB0", "--out": "#93CDEB",
  "--card-edge": "rgba(255,230,200,.08)", "--card-highlight": "rgba(255,230,200,.05)",
  "--card-shadow": "0 1px 2px rgba(0,0,0,.35), 0 10px 28px rgba(0,0,0,.30)",
  "--shadow-pop": "0 30px 80px rgba(0,0,0,.55)", "--shadow-ctl": "0 2px 8px rgba(0,0,0,.30)",
  "--current": "#2D2720", "--shadow-current": "none",
  "--chart-line": "1.8px", "--chart-fill-opacity": ".10", "--exceed-fill-opacity": ".38",
  "--seg-track": "rgba(255,230,200,.07)", "--seg-selected-bg": "#F3EDE4", "--seg-selected-fg": "#1A1612",
  "--chip-chosen-bg": "rgba(255,230,200,.11)", "--chip-chosen-fg": "#F3EDE4", "--chip-chosen-edge": "rgba(255,230,200,.34)",
  "--art-empty": "linear-gradient(145deg, #352D25, #221D18)",
  "--on-photo": "#FFFFFF", "--scrim": "rgba(0,0,0,.55)", "--backdrop": "rgba(12,10,8,.55)",
};

const WARM_DAY = {
  "--bg": "#F1ECE4", "--card-bg": "#FBF8F3", "--surface": "#FBF8F3", "--card-tone": "#FBF8F3",
  "--chip": "#EFE9E0", "--line": "rgba(60,40,20,.09)", "--divider": "rgba(60,40,20,.10)",
  "--text": "#1E1A15", "--muted": "#5E554A", "--faint": "#776D61",
  "--tungsten": "#A55906", "--alert": "#C8382C", "--raised": "#946800", "--good": "#1F8A4F",
  "--s1": "#3B6FD6", "--s2": "#C08E00", "--s3": "#1FA98C", "--out": "#4097D0",
  "--card-edge": "rgba(60,40,20,.08)", "--card-highlight": "rgba(255,255,255,0)",
  "--card-shadow": "0 1px 2px rgba(60,40,20,.06), 0 8px 22px rgba(60,40,20,.07)",
  "--shadow-pop": "0 30px 80px rgba(60,40,20,.22)", "--shadow-ctl": "0 2px 8px rgba(60,40,20,.12)",
  "--current": "#FBF8F3", "--shadow-current": "0 4px 14px rgba(60,40,20,.08)",
  "--chart-line": "1.8px", "--chart-fill-opacity": ".10", "--exceed-fill-opacity": ".38",
  "--seg-track": "rgba(60,40,20,.07)", "--seg-selected-bg": "#1E1A15", "--seg-selected-fg": "#FBF8F3",
  "--chip-chosen-bg": "rgba(60,40,20,.07)", "--chip-chosen-fg": "#1E1A15", "--chip-chosen-edge": "rgba(60,40,20,.55)",
  "--art-empty": "linear-gradient(145deg, #E9E1D5, #F5F0E8)",
  "--on-photo": "#FFFFFF", "--scrim": "rgba(0,0,0,.55)", "--backdrop": "rgba(241,236,228,.55)",
};

export const LOOK_IDS = ["sharp", "editorial", "warm"];
export const DEFAULT_LOOK = "sharp";

export const LOOKS = {
  sharp: { night: SHARP_NIGHT, day: SHARP_DAY },
  editorial: { night: EDITORIAL_NIGHT, day: EDITORIAL_DAY },
  warm: { night: WARM_NIGHT, day: WARM_DAY },
};

export const TOKENS = {
  night: SHARP_NIGHT,
  day: SHARP_DAY,
  scale: {
    "--v-hero": "96px", "--v-l": "64px", "--v-m": "48px", "--v-s": "32px", "--v-xs": "24px",
    "--t-h1": "30px", "--t-title": "18px", "--t-body": "16px", "--t-sub": "14px", "--t-cap": "13px",
    "--t-amb-title": "34px", "--t-amb-pill": "20px", "--t-amb-now": "22px",
    "--t-lead": "17px", "--t-ctl": "15px", "--t-rail": "11.5px", "--t-sheet": "24px",
    "--gap": "14px", "--r-card": "22px", "--r-grid": "var(--r-card)", "--r-ctl": "14px",
    // Header controls' height (the attention pill, the switch, Ambient's Controls icon: a touch target).
    "--h-ctl": "44px",
    // Ambient's header: its row (as tall as the clock's line, so the clock never reaches into the
    // body), the room between its items, the room under it, and the clock's weight (Geist, both modes).
    "--h-amb-head": "52px", "--gap-amb-head": "32px", "--gap-amb-below": "24px", "--w-clock": "500",
    // The page's inset, one per mode: the distance from the screen's edge (the rail's, in the
    // Dashboard) to the content's outer edges, and so to the header's title and clock, on every page
    // and every Ambient screen, the ones that bleed too.
    "--inset-amb": "24px", "--inset-dash": "16px",
    // Ambient's alert pill (filled coral, text in --on-alert): its icon and count, bold, read from across the
    // room; never taller than the clock's capitals (Geist's are 0.7 em).
    "--t-amb-alert": "26px", "--h-amb-alert": "38px",
    // Ambient's own screens (pages/ambient-*.js: climate, air, photos, calendar), built to be read
    // from a distance; near the sofa these sizes, across the room FAR_LARGE's.
    "--v-scr-temp": "64px", "--t-scr-name": "22px", "--t-scr-line": "20px",
    "--t-scr-time": "28px", "--t-scr-event": "34px", "--t-scr-big": "44px", "--t-scr-cap": "16px",
    // The Air screen's main CO₂, one room's wide tile (pages/ambient-air.js).
    "--v-scr-hero": "104px",
    // The Climate screen (pages/ambient-climate.js): the outside tile's value and condition, the
    // one-room view's temperature, the smallest a room's temperature gets in a dense grid, the
    // smallest text on an Ambient screen and the height of a tile's curve of the day.
    "--v-scr-out": "72px", "--v-scr-solo": "144px", "--v-scr-min": "40px", "--t-scr-cond": "24px",
    "--t-scr-min": "18px", "--t-scr-hum": "22px", "--t-scr-mm": "20px", "--h-scr-curve": "76px", "--t-scr-room": "28px",
    // The appliances' screen (pages/ambient-appliances.js): the time left of one of several machines; one alone has --v-scr-hero.
    "--v-apl": "88px",
    // The appliances' page: what is measured or set, of one of two machines; one alone has --v-m.
    "--v-fact": "38px",
    // The buttons that are held (widgets/appliance-sheet.js): wider than the finger on them, so that the ring is seen. Stop is the smaller.
    "--d-hold": "104px", "--d-hold-stop": "56px",
    // A photo shown whole lies over a blurred, dimmed copy of itself (widgets/photo-fill.js).
    "--photo-dark": "#101316", "--photo-halo": "0 1px 3px rgba(255,255,255,.62), 0 0 18px rgba(255,255,255,.42)",
    "--photo-halo-subtle": "0 1px 2px rgba(255,255,255,.56)",
    "--photo-blur": "36px", "--photo-dim": ".55",
    // Photo captions are read from across the room: the title and the date near the sofa (the overview's
    // photo card and Ambient's Photos screen; across the room FAR_LARGE's title), the Dashboard Photos
    // page's own sizes, and the shade under them: low and short, so the photo keeps its light, with a soft glow under the text for a bright photo.
    "--t-cap-title": "30px", "--t-cap-date": "24px", "--t-dph-title": "32px", "--t-dph-date": "22px",
    "--cap-shade": "linear-gradient(0deg, rgba(0,0,0,.34) 0%, rgba(0,0,0,.16) 12%, rgba(0,0,0,.05) 22%, transparent 30%)",
    // The header over a photo: a faint, eased shade at the top; the glow under the clock does the rest.
    "--photo-scrim": "linear-gradient(180deg, rgba(0,0,0,.26) 0%, rgba(0,0,0,.12) 45%, rgba(0,0,0,.03) 80%, transparent 100%)",
    "--t-photo-camera": "clamp(13px, 1.45vw, 19px)",
    "--cap-glow-subtle": "0 1px 2px rgba(0,0,0,.58), 0 0 3px rgba(0,0,0,.30)",
    "--cap-drop-subtle": "drop-shadow(0 1px 2px rgba(0,0,0,.54))",
    "--cap-glow": "0 1px 3px rgba(0,0,0,.6), 0 0 24px rgba(0,0,0,.5)", "--cap-drop": "drop-shadow(0 1px 3px rgba(0,0,0,.6))",
    // The room's level on the Music page (--v-db, the unit --t-db-unit) and the takeover (--v-db-amb).
    "--v-db": "28px", "--v-db-amb": "32px", "--t-db-unit": "20px", "--t-db-unit-amb": "20px", "--t-np-q-amb": "18px",
  },
};

// Ambient across the room is read from a few metres: its notes, labels and secondary values grow
// (captions and subtitles ~1.35x, body ~1.25x, titles ~1.2x, the small values ~1.25x). Close up
// (near, hand) and the Dashboard keep the scale above.
export const FAR_AMBIENT = {
  "--t-title": "22px", "--t-body": "20px", "--t-sub": "19px", "--t-cap": "17.5px",
  "--v-s": "40px", "--v-xs": "30px",
};

// Across the room Ambient shows fewer, larger things. The overview's cards (pages/ambient-far.js
// mounts them with `far`) take the *-far sizes; the header's title and sentence grow with them
// (the clock is clockSize), and Ambient's own screens take their across-the-room sizes (--*-scr-*).
export const FAR_LARGE = {
  "--v-hero-far": "156px", "--v-out-far": "60px", "--v-co2-far": "76px",
  "--t-title-far": "26px", "--t-label-far": "24px", "--t-main-far": "32px",
  "--t-amb-title": "42px",
  // The header across the room: the row as tall as the 64 px clock, the alert pill 28 px in 44.
  "--h-amb-head": "64px", "--t-amb-alert": "28px", "--h-amb-alert": "44px",
  // Ambient's screens across the room: a room's temperature ~80 px, names 28, lines 24, an event's
  // time 36 and title 44.
  "--v-scr-temp": "84px", "--t-scr-name": "28px", "--t-scr-line": "24px",
  "--t-scr-time": "36px", "--t-scr-event": "44px", "--t-scr-big": "56px", "--t-scr-cap": "20px",
  // The Air screen with one room: its CO₂ at hero size in the main tile (the other readings take --v-scr-temp).
  "--v-scr-hero": "144px",
  // The Climate screen across the room (v14 D and A): the outside 92, one room 184, a room never
  // under 48 in a dense grid, nothing under 22, the curve of the day 96 high.
  "--v-scr-out": "92px", "--v-scr-solo": "184px", "--v-scr-min": "48px", "--t-scr-cond": "30px",
  "--t-scr-min": "22px", "--t-scr-hum": "32px", "--t-scr-mm": "22px", "--h-scr-curve": "96px", "--t-scr-room": "36px",
  "--v-apl": "116px",
  // The overview's Inside, Outside and Air cards (v14 O2): the inside 112, the outside 64, the CO₂ 88.
  // Photo captions (title 38 px, the date stays 24) and the level of the room in the takeover, read
  // from across the room: the number 64, its "dB in the room" 26.
  "--t-cap-title": "38px", "--v-db-amb": "64px", "--t-db-unit-amb": "26px",
  // The takeover's quality line (the source, "Apple TV"; the quality) read from across the room.
  "--t-np-q-amb": "28px",
  "--v-in-far": "112px", "--v-sky-far": "64px", "--v-air-far": "88px", "--t-note-far": "22px",
};

// The temperature tint (v14): one scale for every room, cool → neutral → warm, so tints compare
// between rooms. Warm is a soft clay, apart from tungsten (on) and coral (attention). By day the
// same hues a step deeper, so a curve still reads on a white card.
export const TEMP_TINT = {
  night: { "--temp-cool": "#7EA4F0", "--temp-neutral": "#D4D1C8", "--temp-warm": "#E7A982" },
  day: { "--temp-cool": "#4F7BD6", "--temp-neutral": "#8E897D", "--temp-warm": "#C47A4E" },
};

// The outside's sky (v14 A): a gradient per condition and time of day, dimmed so the panel never
// outshines the room at night; white text on every sky. Day and night themes share them.
export const SKY = {
  "--sky-clear-day": "radial-gradient(90% 70% at 85% 0%, rgba(255,236,190,.22), transparent 65%), linear-gradient(172deg, #1F4A82 0%, #2C64A3 55%, #4683BF 100%)",
  "--sky-clear-night": "radial-gradient(1.5px 1.5px at 18% 22%, rgba(255,255,255,.55), transparent), radial-gradient(1.5px 1.5px at 64% 14%, rgba(255,255,255,.45), transparent), radial-gradient(1px 1px at 82% 38%, rgba(255,255,255,.5), transparent), radial-gradient(1px 1px at 36% 48%, rgba(255,255,255,.35), transparent), linear-gradient(172deg, #0E1424 0%, #16203A 55%, #1F2B4A 100%)",
  "--sky-cloudy-day": "radial-gradient(80% 60% at 15% 0%, rgba(255,255,255,.10), transparent 70%), linear-gradient(172deg, #454C5A 0%, #555B69 55%, #646872 100%)",
  "--sky-cloudy-night": "radial-gradient(130% 80% at 85% 120%, rgba(214,150,140,.36), transparent 60%), radial-gradient(80% 60% at 10% 0%, rgba(150,170,205,.25), transparent 70%), linear-gradient(172deg, #2D3442 0%, #3B3F50 50%, #4B4555 100%)",
  "--sky-rain": "repeating-linear-gradient(115deg, rgba(255,255,255,.035) 0 2px, transparent 2px 9px), linear-gradient(172deg, #232C3B 0%, #2D3747 55%, #37414D 100%)",
  "--sky-snow": "radial-gradient(90% 70% at 20% 0%, rgba(255,255,255,.12), transparent 70%), linear-gradient(172deg, #4A5769 0%, #5E6C80 55%, #748194 100%)",
  "--sky-fog": "radial-gradient(120% 60% at 50% 100%, rgba(255,255,255,.06), transparent 70%), linear-gradient(172deg, #34332F 0%, #3D3B37 55%, #46433E 100%)",
  "--sky-dusk": "radial-gradient(120% 80% at 70% 120%, rgba(230,160,110,.38), transparent 60%), linear-gradient(172deg, #252948 0%, #383655 55%, #544458 100%)",
  "--on-sky": "#FFFFFF", "--on-sky-muted": "rgba(255,255,255,.80)", "--on-sky-faint": "rgba(255,255,255,.70)",
  "--sky-edge": "inset 0 0 0 1px rgba(255,255,255,.06), inset 0 1px 0 rgba(255,255,255,.08)",
};

// The machines (widgets/appliance.js): the light inside them, water, foam, glass and the digits on their
// display. A machine is an object with its own light, so these do not follow the theme or the look. Red, green
// and blue only: the painter and applianceCss() add the opacity.
export const APPLIANCE = {
  water: "79,209,181", heat: "255,138,36", alert: "255,107,95", light: "214,230,238",
  waterTop: "150,205,210", waterDeep: "34,88,102", shine: "255,255,255", dark: "6,7,9", lamp: "255,250,240", lampWarm: "255,132,30", digits: "142,240,220", digitsHeat: "255,196,122",
};

// The same as custom properties of a machine: its hole, the shade in it, one glow per tone, the ring's
// inner shadow over the drum's edge, the shadow it stands on (cqh: a hundredth of the machine's room), the light on a display at rest.
const tint = (name, a) => `rgba(${APPLIANCE[name]},${a})`;
const glow = (name, inner, outer, as = name) => ({
  [`--app-glow-${as}`]: `radial-gradient(closest-side, ${tint(name, inner * .35)} 0%, ${tint(name, inner * .55)} 60%, ${tint(name, inner)} 100%)`,
  [`--app-halo-${as}`]: `0 0 2.6cqh ${tint(name, outer)}, 0 0 .5cqh ${tint(name, outer)}`,
});
export const applianceCss = () => decls({
  "--app-hole": `rgb(${APPLIANCE.dark})`,
  ...Object.fromEntries(["water", "heat", "light"].map((n) => [`--app-air-${n}`, `radial-gradient(ellipse 50% 94% at 50% 0%, ${tint(n, .4)} 0%, ${tint(n, .24)} 34%, ${tint(n, .08)} 68%, ${tint(n, 0)} 100%)`])),
  // A TV that is on: a play of light and no picture, and what falls of it on the wall behind.
  "--app-scene": `linear-gradient(160deg, ${tint("waterDeep", .95)} 0%, ${tint("dark", 1)} 100%)`,
  ...Object.fromEntries([["water", .5], ["heat", .34], ["light", .4]].map(([n, a]) => [`--app-scene-${n}`, `radial-gradient(closest-side, ${tint(n, a)} 0%, ${tint(n, a * .45)} 50%, ${tint(n, 0)} 100%)`])),
  "--app-scene-wall": `radial-gradient(closest-side, ${tint("water", .3)} 0%, ${tint("water", .14)} 60%, ${tint("water", 0)} 100%)`,
  "--app-sheen": `linear-gradient(115deg, ${tint("shine", .09)} 0%, ${tint("shine", .03)} 38%, ${tint("shine", 0)} 38.4%)`,
  "--app-shade": `radial-gradient(circle at 50% 46%, ${tint("dark", .8)} 0%, ${tint("dark", .92)} 55%, ${tint("dark", 1)} 100%)`,
  "--app-lip": `inset 0 1.7cqh 2.4cqh ${tint("dark", .8)}, inset 0 0 1.6cqh .3cqh ${tint("dark", .85)}, inset 0 -.2cqh .5cqh ${tint("shine", .1)}`,
  "--app-under": `radial-gradient(closest-side, ${tint("dark", .75)} 0%, ${tint("dark", .5)} 55%, ${tint("dark", 0)} 100%)`,
  "--app-floor": `radial-gradient(closest-side, ${tint("dark", .6)} 0%, ${tint("dark", .34)} 55%, ${tint("dark", 0)} 100%)`,
  // Three bars, as a display has that waits to be set, and their shine around them.
  "--app-standby": [30, 50, 70].map((x) => `linear-gradient(${tint("digits", .95)}, ${tint("digits", .95)}) ${x}% 50% / 11% 9% no-repeat`).join(", ") + `, radial-gradient(ellipse 60% 75%, ${tint("digits", .3)}, ${tint("digits", 0)})`,
  // What is in a battery, with a bright upper edge; its glass is over it.
  "--app-charge": `linear-gradient(to bottom, ${tint("digits", .95)} 0, ${tint("digits", .95)} .6cqh, ${tint("digits", .62)} .7cqh, ${tint("digits", .4)} 100%)`,
  // The lamp in a dishwasher that works: white light, laid over the racks as light falls (overlay): dishes and
  // glass shine, shadows stay dark. Orange while it dries.
  ...Object.fromEntries(["lamp", "lampWarm"].map((n) => [`--app-${n === "lamp" ? "lamp" : "lamp-warm"}`,
    `radial-gradient(ellipse 72% 72% at 50% 50%, ${tint(n, .45)} 25%, ${tint(n, .4)} 70%, ${tint(n, .3)})`])),
  // An oven's elements, out of sight above and below its window; the water in a kettle, its bubbles; steam (widgets/appliance-kitchen.js).
  ...Object.fromEntries([["top", "0%"], ["bottom", "100%"]].map(([n, y]) => [`--app-ember-${n}`, `radial-gradient(ellipse 58% 100% at 50% ${y}, ${tint("heat", .62)} 0%, ${tint("heat", .26)} 45%, ${tint("heat", 0)} 100%)`])),
  "--app-kettle-water": `linear-gradient(to bottom, ${tint("shine", .5)} 0, ${tint("waterTop", .42)} 1.4%, ${tint("waterDeep", .5)} 34%, ${tint("waterDeep", .74)} 100%)`,
  "--app-bubble": `radial-gradient(circle at 34% 30%, ${tint("shine", .95)} 0%, ${tint("waterTop", .5)} 34%, ${tint("waterTop", .16)} 64%, ${tint("shine", .5)} 100%)`,
  "--app-soft": "radial-gradient(ellipse 50% 50% at 50% 50%, black 12%, transparent 100%)",
  "--app-wisp": `radial-gradient(closest-side, ${tint("light", .5)} 0%, ${tint("light", .24)} 48%, ${tint("light", 0)} 100%)`,
  "--app-mark": tint("shine", .92), "--app-mark-back": tint("dark", .5),
  ...glow("water", .2, .34), ...glow("heat", .4, .62), ...glow("alert", .34, .6), ...glow("light", .07, .16), ...glow("light", .2, .42, "on"), ...glow("lamp", .07, .16), ...glow("lampWarm", .12, .26, "lamp-warm"),
});

// The look a value names, or the default for anything else.
export const lookOf = (v) => (LOOK_IDS.includes(v) ? v : DEFAULT_LOOK);

// The look a screen shows: the first that names a look of `?look=` on the page's address (for
// trying one), the screen's look helper, the card config's `look`; else the default.
export const resolveLook = (...candidates) => candidates.find((v) => LOOK_IDS.includes(v)) ?? DEFAULT_LOOK;

// What stands on coral (--alert filled: the attention pill): near black on the light night coral,
// white on the deeper day coral; each is at least 4.5:1 against its coral.
const ON_ALERT = { night: "#141414", day: "#FFFFFF" };

// One look's colours for a theme, with what is derived from them: --card (= --card-bg),
// --shadow-card (the card's shadow, its hairline and its top highlight) and --on-alert.
export function lookTokens(look, theme) {
  const set = LOOKS[lookOf(look)][theme === "light" ? "day" : "night"];
  return {
    ...set,
    "--card": set["--card-bg"],
    "--on-alert": ON_ALERT[theme === "light" ? "day" : "night"],
    "--shadow-card": `${set["--card-shadow"]}, inset 0 0 0 1px ${set["--card-edge"]}, inset 0 1px 0 ${set["--card-highlight"]}`,
  };
}

const FONT_STACK = {
  geist: '"Geist", system-ui, sans-serif',
  system: 'system-ui, -apple-system, "Segoe UI", sans-serif',
  own: 'var(--ramka-own-font, system-ui), system-ui, sans-serif',
};

const decls = (o) => Object.entries(o).map(([k, v]) => `${k}: ${v};`).join(" ");

// Placement changes sizes, never places: the clock is 30 in the Dashboard, 52 in Ambient, 64 across
// the room (84 crowded the content on a wall tablet).
export const clockSize = (ui, placement) => (ui === "ambient" ? (placement === "far" ? 64 : 52) : 30);

// The font setting picks the stack (geist, system, own); without one the Ramka's own Geist.
// Ambient across the room adds FAR_AMBIENT and FAR_LARGE over the scale.
// The look's tokens come after the scale, so a look may change a size (editorial's wider gap).
export function tokenCss(theme, ui, placement, font = "geist", look = DEFAULT_LOOK) {
  const far = ui === "ambient" && placement === "far" ? ` ${decls(FAR_AMBIENT)} ${decls(FAR_LARGE)}` : "";
  const tint = TEMP_TINT[theme === "light" ? "day" : "night"];
  return `:host { ${decls(TOKENS.scale)}${far} ${decls(lookTokens(look, theme))} ${decls(tint)} ${decls(SKY)} --t-clock: ${clockSize(ui, placement)}px; --font: ${fontStack(font || "geist")}; }`;
}

// A constructable stylesheet where the environment has one; otherwise an object carrying the same text.
export function tokenSheet(theme, ui, placement, font, look) {
  const css = tokenCss(theme, ui, placement, font, look);
  if (typeof CSSStyleSheet === "function" && "replaceSync" in CSSStyleSheet.prototype) {
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
      sheet.cssText = css;
      return sheet;
    } catch { /* fall through */ }
  }
  return { cssText: css, cssRules: [] };
}

export const fontStack = (font) => FONT_STACK[font] ?? FONT_STACK.system;

// The installed files carry a version query on their import URL; the font URL keeps it so a new
// version is never served from a stale cache.
export function fontFace(font, base) {
  if (font !== "geist") return "";
  const url = new URL("Geist-Variable.woff2", base).href + new URL(import.meta.url).search;
  return `@font-face { font-family: "Geist"; font-weight: 100 900; font-style: normal; font-display: swap; src: url("${url}") format("woff2"); }`;
}
