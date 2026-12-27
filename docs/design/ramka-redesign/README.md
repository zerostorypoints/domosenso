# Ramka redesign: explorations for discussion

Where the Ramka could go visually, as static pages to look at and argue about. Nothing here
changes the Ramka's cards or a home's dashboard. Each option is one HTML file at the tested
tablet's 1100 × 720 CSS px (`devices/tcl-9469x.yaml`), with the demo home's content (Alex and
Sam's rooms, the demo's ambient pictures and album covers) and made-up values.

**The goal:** the Ramka should look premium and modern, like a product chosen for the room, with
**the right amount** of information: not less than today, but each screen answering a few questions
at a glance, with the detail one tap deeper.

## How to look at the options

Open a `prototype.html` in a browser from a checkout of this branch (the pages load the demo's
pictures from `examples/demo-home/media/` by relative path, and the Geist font from Google Fonts).
Buttons under the tablet switch pages where an option has more than one. The pull request has
screenshots and links that open each page straight from GitHub.

**Two picture sets.** v2 and both v3 options have a *Picture* switch under the tablet (or
`?pic=photo` in the address): **Demo art** uses the demo home's generated ambient pictures, **Home
photo** uses real photos from a Ramka's album (`photos/`, flamingos in the Camargue). The photos are
a contributor's own, published for this discussion with their permission and with their EXIF data
removed. They are **not** covered by the exception in `AGENTS.md` (that one names only the photos in
`.github/readme/`): before anything from this draft lands, they are replaced by demo images or the
exception is agreed and documented.

**Night and day.** The same three options also have a *Mode* switch (or `?mode=day`). **Night** is
the graphite set below. **Day** is cool stone `#E7E9EC` with white cards, near-black type
`#1A1B1F` and a soft two-layer shadow; the accent darkens to `#B8650A` and the alarm to `#D63B2F`
so both stay readable on white; on a picture, the glass turns white with dark type, and the clock
stays white on the picture. The demo art follows the time (dusk at night, the meadow by day); the
home photo stays. A warm cream background was avoided on purpose: it is the default of generated
designs.

## The options

| option | idea | files |
|---|---|---|
| **v2, photo hero** | A picture takes the left 40 % with the clock, the weather and one plain-language alert on it; Climate, Air, Music and House as cards beside it. A now-playing page with a large cover. | [v2-photo-hero/prototype.html](v2-photo-hero/prototype.html) |
| **v3, rail** | A narrow menu of small icons on the left, one per Ramka page (home, climate, air, music, photos, plants, calendar; settings at the bottom). The active page gets a chip and the accent; a red dot marks a page that needs attention. A wide letterbox picture on top, four equal cards below. | [v3-rail/prototype.html](v3-rail/prototype.html) |
| **v3, gallery** | The whole screen is the picture; the clock sits on it bottom left, the alert as a pill top left, and the house in four frosted cards on the right. House states become tags. | [v3-gallery/prototype.html](v3-gallery/prototype.html) |
| **Climate, Air, Music and Photos pages** | One tap below the home screen, in the v3 rail shell (the left icons switch pages, the house goes back to the v3 rail home). **Climate:** the temperature of every room over 7 days or 24 h in the rooms' series colours, outside dashed on its own scale; the rooms with now and this week's range; Outside (feels like, wind, the frost to come) and Humidity (the rooms on a 30–50 % comfort band). **Air:** the verdict and the room that needs attention first, in a sentence; the four readings (tap one to chart it); the chosen reading over 4 h or 24 h with the Ramka's own raised and high limits (CO₂ 800 and 1200 ppm) and a window-open event on the same time axis. **Music:** the cover sets the page's light; which speaker plays, the title, large controls, the quality, the room's sound as a quiet wave with its level in dB (audio-sensor), what comes next and the volume. **Photos:** one photo large with its event (the folder path, `Provence › Camargue`) and date as the caption, dots for the turn's photos, the next events with a thumbnail, photo count and month, and *Stay here* and *Next event*; demo art or the home photo. Night and Day. | [v3-pages/prototype.html](v3-pages/prototype.html) |
| **v3 complete** (the v3 direction, every view) | Every view the Ramka has today in the v3 rail shell, so v3 can be judged as a whole Ramka. The rail now has **Home** and **Controls** on top, then the ambient pages (Climate, Air, Music, Photos, Plants, Status, Calendar). **Controls:** music under the thumb (cover, transport, volume − and + with a slider, *Standby*, *Calendar*), the lights as tiles with their level (an unreachable light greyed and inert), *All lights off*, the awnings with out, stop and in, the running timer and quick starts, *On approach* and *Exit*; **Plan** is its second view, the floor plan with one layer at a time (Climate or Plants). **Music** gets the HiFiSync tabs: *System* (the chain of components, one highlighted in turn with its details) and *Room* (the room from above, the pair's angle and distances, who is on the sofa). **Plants:** a page of six, those that need something first, each with its 7-day soil moisture against its watering line, amber and never red. **Status:** the flat in large type; the dishwasher and the power meters open a detail (power over 24 h with the events that explain the peaks). **Calendar:** today large with the to-do list, the next six days beside it. **Over the page:** the weather warning takes the alert's place on the home picture and puts a *Wind warning* button on the controls (its list as a sheet), the wind's "Awnings rolled in" notice, the running timer. Night and Day. | [v3-complete/prototype.html](v3-complete/prototype.html) |
| **v4, spatial** (a completely different approach) | The home's floor plan is the dashboard and the menu: no icon menu, no tiles, no pages. Each room shows its own state on the plan (a warm glow where lights are on, the temperature, a coral outline where the air is poor, what plays where). **Lenses** at the bottom (Home, Climate, Air, Light) recolour the same plan instead of opening pages; **tapping a room** zooms into it and the side panel becomes that room (its climate, the CO₂ of the last day, lights, blinds, window). The side panel otherwise holds now and next for the whole home. The plan is the demo's `floorplan.json` (the floorplan component). Night and Day. | [v4-spatial/prototype.html](v4-spatial/prototype.html) |
| **v5, the day as the menu** (another different approach) | Where v4 organises the home by space, v5 organises it by time. One timeline across the screen: earlier on the left, now as a fixed line, coming up on the right. Lanes hold what the home knows: the sky (its light from the sun, the temperature, the frost to come), the home's events and automations (the dishwasher, the door locked, the lights fading at 23:00, the blinds going up), the calendar, and the office air with where it is heading if nothing changes. The header names what comes next. Navigation is moving through time (*Earlier*, *Now*, *Tomorrow morning*; on the tablet, swiping) and tapping anything on the line opens it as a sheet. Night and Day. | [v5-timeline/prototype.html](v5-timeline/prototype.html) |
| **Sketches** | Three rough one-screen sketches of new directions (widgets and dock, rooms first, cinema bars), to pick a direction before building. Rooms first and cinema bars were taken further as v8 and v9; every other option stays open. | [sketches/prototype.html](sketches/prototype.html) |
| **v8, rooms first** (new, from sketch 2) | The tabs are the home's rooms, not functions. *All rooms* shows every room with the same anatomy (temperature, humidity, lights, music, air, blinds; a warm glow where lights are on, a coral outline where the air is poor) and a strip for now, next and tonight. A room's tab, or tapping its card, opens the room: its climate large with the day's line, its air, and what can be switched in it, with the room's alert on top when it has one. Night and Day. | [v8-rooms/prototype.html](v8-rooms/prototype.html) |
| **v9, cinema bars** (new, from sketch 3) | The picture between two bars, like a film. The top bar holds the time, the weather and the picture's caption; the bottom bar the home's state and small icon tabs; on the picture, only the alert and what plays. A tab opens its page inside the frame (Climate, Air, Music) while the picture blurs behind it and the bars stay. Home photo or demo art; in day mode the bars turn to paper. | [v9-cinema/prototype.html](v9-cinema/prototype.html) |
| **v10, by placement** (a reply to the review) | The home screen depends on where the Ramka hangs, a setting of its own. **Across the room:** the v2 layout made leaner: the clock on the photo, three readings in fixed places, *Now* and *Next*; the one alert takes the top reading's place, leading with the room and the reading. **Near the sofa:** the summary of the room the Ramka is in (temperature, CO₂, humidity, PM2.5, sound, each with its limit and its last 24 h), the rest of the home as one strip. **Photos between bars** (from v9) when nobody uses it, the alert in the bottom bar and never on the photo. **Air** leads with the affected room and reading, the configured limits and the recorded window event; **Climate** draws outside on its own chart under the same time axis instead of a second scale. The detail pages use the v3 rail with a label under every icon. **Settings** keep placement, room, idle layout, theme (by hand, as today) and the typeface as separate choices; the typeface ships with the Ramka. Night and Day, home photo and demo art; the tokens are scoped to the Ramka's stage. | [v10-placement/prototype.html](v10-placement/prototype.html) |
| **v11, combined** (v3 complete with the review) | The cards, charts, controls, plants and plan of v3 complete, with what the review and v10 added. **Home by placement:** *across the room*, the photo tall with the clock and three cards in fixed places (the one alert on top with its trend, or the inside temperature when nothing needs attention), then *Now* and what plays; *near the sofa*, the room the Ramka hangs in (its climate large with the day's line and the outside under it, its air, its music and its switches), the rest of the home as one strip. **Photos between bars** (from v9) when nobody uses it. The rail has a label under every icon. **Air** leads with the room and the reading, the rooms worst first, the score as a footnote. **Climate** draws outside in its own band under the same time axis. **Settings** for placement, room, idle screen, theme and the bundled typeface. Night and Day, home photo and demo art. | [v11-combined/prototype.html](v11-combined/prototype.html) |
| **v12, unified** (v11 reviewed for one layout) | Every screen in one shell: the rail, the same header (title, a sentence of state, then attention, the page's switch, weather and time) and cards in fixed places. **Home** across the room or near the sofa uses that shell; placement changes what Home shows and the clock's size, not where things are. **No separate photo layout:** idle turns the pages as today, the photo is a card with its caption. **Fixed content:** Home's Air card is CO₂ by room in one order, not "the worst thing"; attention is one pill in the header on every page, a rail dot and the reading in coral. Toasts bottom right. One value scale. The rules are in [DESIGN-SYSTEM.md](v12-unified/DESIGN-SYSTEM.md). | [v12-unified/prototype.html](v12-unified/prototype.html) |
| **v13, modes** (a reply to the review of v12) | Two modes of one product. **Ambient**, read from where you are: no rail, the date and a larger clock in the same header, cards that never change subject, nothing that switches. **Dashboard**, for a person at the screen: v12's rail and pages, the same on the Ramka, a wall panel and an iPad. Turning through screens in Ambient is opt-in per screen. A tap, or someone walking up, opens the Dashboard; a tap on a card opens its page; it returns to Ambient after a minute. Placement changes Ambient only. Controls lists only the devices chosen for the screen, and opening it switches nothing. Empty states for a home with no sensor or no device. The rules are in [DESIGN-SYSTEM.md](v13-modes/DESIGN-SYSTEM.md). | [v13-modes/prototype.html](v13-modes/prototype.html) |
| v1, type on light (dropped) | Large serif numbers set directly on a sky-coloured gradient that follows the sun, no cards. Without cards and imagery it read as unfinished rather than premium. Kept for the record. | [v1-cinematic/prototype.html](v1-cinematic/prototype.html) |

**The Ramka on a phone:** a review of the built Ramka NG at phone sizes, with priorities and an order of work:
[phone-review/README.md](phone-review/README.md).

v2 and the two v3 options share one system:

- **Surfaces:** a graphite background `#18191C`, cards `#232428` with 22–24 px corners and one soft
  shadow, chips `#303136`; on a picture, frosted glass instead of cards.
- **One card anatomy:** icon chip, title, one grey sub-line, then the values or the object, then at
  most one control.
- **Colour only for state:** a warm accent `#FFB25B` for what is on or running, coral `#FF6257` for
  the one thing that needs attention. Everything else is greys and the pictures' own colours.
- **Type:** Geist; a thin 120–150 px clock is the one typographic flourish. Primary values 24–30 px
  in lists, 72–84 px for a single verdict (the air score).
- **Words:** an alert says what is wrong and what to do ("Office air is stale. CO₂ is at 1240 ppm.
  Ten minutes with the window open will clear it."), not a code or a colour alone.
- **Imagery:** the picture is the cinematic part. On a real Ramka it would be the home's own photo
  albums (the photos page already has them) and, while music plays, the album cover.

## Inspirations

| reference | what makes it look premium | what we take | what we leave |
|---|---|---|---|
| [Ruud Mens, Home Assistant dashboard](https://github.com/ruudmens/home-assistant-dashboard), with the [write-up on lazyadmin.nl](https://lazyadmin.nl/smart-home/home-assistant-custom-dashboard/) | a large room picture next to square tiles, each tile with a picture of the real object that changes with its state; warm charcoal, one accent, Poppins; built from button-card, layout-card and card-mod | the tile anatomy; pictures that follow state; the icon menu on the left | his layout and gold-on-charcoal theme; AI-generated room renders |
| [Handj, Smart Home Concept](https://dribbble.com/shots/20757344-Smart-Home-Concept-Design-originality) (the source Ruud credits) | a family of screens next to a physical dial; music as a full-bleed cover; ambient clock screens built on an image; one cyan accent | the ambient clock as a picture, not a widget; the dial (the catalog's knob) as part of the system | the marketing composition |
| [Victoria Grinevich, Smart Home Dashboard](https://dribbble.com/shots/25248365-Smart-Home-Dashboard) (Dribbble's most popular "smart home panel") | photographed objects fill the tiles; the control is a small glass pill on the photo; numbers in a quiet list beside them | glass controls on a picture; numbers as a list, not a tile each | the pastel energy cards, the app-style sidebar |
| [LINE & STONE, Smart Home UI: Kitchen Morning](https://dribbble.com/shots/27945694-Smart-Home-UI-Kitchen-Morning-Living-Room-Solar-Energy) | a full-bleed room photo; a short timeline for the day; one plain-language heads-up | the alert written as a sentence that says what happened and what it means | the cream and terracotta palette |
| [yieldy, Smart Home App](https://dribbble.com/shots/25693779-Smart-Home-App) | a counter-example | | tiles filled with saturated colour and rows of toggles look cheap next to the others |

Browsing pages used: Dribbble searches for [smart home panel](https://dribbble.com/search/smart-home-panel)
and [smart home tablet](https://dribbble.com/search/smart-home-tablet), and
[Nixtio's home automation tag](https://dribbble.com/Nixtio/tags/home-automation).

Reading behind the choices:

- [Wall-mounted tablet UI design](https://artofstyleframe.com/blog/wall-mounted-tablet-ui-design/) and
  [Smart home dashboard UI design](https://artofstyleframe.com/blog/smart-home-dashboard-ui-design/)
  (one design blog, 2026): design for a one-second glance from about 2 m, status first, no scrolling
  on the main view, size type by viewing distance (heuristics, not a standard).
- [Improving frontend design through skills](https://claude.com/resources/articles/improving-frontend-design-through-skills)
  (Anthropic): why generated interfaces converge on one look, and the plan-then-critique pass used
  here.
- [Bubble Card](https://github.com/Clooos/Bubble-Card): the most used card collection for polished
  Home Assistant dashboards, for comparison with the Ramka's own cards.
- Agent skills seen while researching: [ha-dashboard-design](https://github.com/tonylofgren/supercharge-smart-home-claude-skills)
  (bespoke dashboards from button-card, card-mod and layout-card) and
  [homeassistant-ai/skills](https://github.com/homeassistant-ai/skills) (dashboard mechanics, not
  visual design).

## Questions for the discussion

1. Which composition: picture beside cards (v2), menu and letterbox (v3 rail), or picture first
   (v3 gallery)? Or a mix, for example the gallery as the ambient view and v2 when someone walks up?
2. The icon menu on the left: keep it (pages are findable without swiping) or keep swiping?
3. The picture: the home's own albums, a calmer set chosen per season or time of day, or both?
4. The accent: one fixed warm colour, or taken from the current picture or album cover?
5. Typeface: Geist (used here), another modern sans, or keep the system font?
6. Day mode: today the theme mode is a dark/light helper applied at start and on every change, set
   by hand; nothing switches it with the sun. Should it stay manual, or should automatic switching
   (with the sun, or with the room's light) be added as a separate choice? And does the day picture
   follow too?
7. Navigation: pages behind a menu (v3 rail), or the plan with lenses and zoom (v4 spatial)? Would
   v4 hold up in a home with two floors or ten rooms? Or time as the menu (v5 timeline)?
