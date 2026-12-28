# Ramka design system (v13)

The rules the v13 prototype follows. They build on [v12's](../v12-unified/DESIGN-SYSTEM.md) and
answer the review of v12 on the pull request: Ramka Classic as a home's first template, Ambient
and Controls as two states, and placement kept apart from someone approaching. Prototype:
[prototype.html](prototype.html).

## What changed from v12

| v12 | What the review and the use cases showed | v13 |
|---|---|---|
| One shell everywhere, the rail included | Across the room the rail is unreadable and only takes width; it is useful once a person is at the screen | Two modes. **Ambient** has no rail; **Dashboard** has the rail and the pages |
| Home across the room or near the sofa | Placement is a setting; "someone walked up" is an event at runtime | Placement changes Ambient only. Approaching or a tap opens the Dashboard (or Controls, if the screen is set so) |
| Home near the sofa held the lights and blinds | In Ambient nothing should switch by accident | Ambient near the sofa shows the room, its music and the photo; the switches are in the Dashboard |
| One screen: the Ramka on the wall | The same UI is wanted on a wall panel and on an iPad in the hand | One Dashboard for every screen; each screen has its own Ambient setting, approach behaviour and chosen devices |
| No empty states | A fresh home may have no sensor or no device mapped yet | Ambient works with the clock, weather and photos alone; the Dashboard says what is missing in the card where it would be |

## Principles

1. **Two modes, one product.** Ambient is for reading from where you are. Dashboard is for a
   person at the screen. Both use the same header, cards, type and colour; only the rail and the
   sizes differ.
2. **A place means one thing.** A card shows the same subject every time it is drawn. Content
   does not swap because something became worse; the value and its colour change.
3. **Attention has one voice.** A coral pill in the header, a dot on the rail item of its page,
   the reading in coral in its own card. In Ambient the pill is larger. Nothing else is coral.
4. **Placement scales Ambient; the Dashboard is the same everywhere.** Across the room Ambient
   shows fewer, larger things and an 84 px clock. Near the sofa it is the room. In the hand there is
   no Ambient until the iPad is on its stand.
5. **Looking never switches anything.** Opening the Dashboard, or Controls, changes no device.
   Only a second, deliberate tap on a control acts. Ambient has no controls.
6. **The photo is content, not chrome.** A photo card with its caption, never a background
   behind text or controls.
7. **Colour is state.** Tungsten amber means on, coral means needs attention, green and grey are
   for plants and words of air quality. Everything else is neutral.
8. **Same gesture, same result.** In Ambient a tap anywhere opens the Dashboard's Home, and a tap
   on a card opens that card's page. In the Dashboard, a card with a chevron opens more about it, a
   tile switches, the rail goes to a page.
9. **Empty is an instruction.** With no source mapped, a card says what is missing and where to
   fix it, once, in its own place. Ambient never shows setup prompts; it shows what it has.
10. **Same kind, same form.** As v12's principle 8: a room or a device without data is built like its
    neighbours, with "—" for the value.

## The two modes

```
Ambient                                         Dashboard
┌─────────────────────────────────────────┐     ┌────┬────────────────────────────────────┐
│ Sunday 6 December  [pill][Controls] ☁ 21:13│     │rail│ Home  a sentence   [pill] ☁ 21:13 │
│ a sentence of state                      │     │    ├────────────────────────────────────┤
├─────────────────────────────────────────┤     │Home│                                    │
│                                         │     │... │  cards on the grid                 │
│  cards, larger, read from where you are │     │    │                                    │
│                                         │     │Amb.│                          [toasts]  │
│                                  [toasts]│     │Set.│                                    │
└─────────────────────────────────────────┘     └────┴────────────────────────────────────┘
```

- **Ambient header:** the date as the title and one sentence of state; on the right, in order:
  the attention pill, **Controls** (the visible way in, where a page's own switch sits), weather,
  time at 64 px (84 px across the room).
- **Dashboard header:** as in v12. Title (the page's name), a sentence of state, then attention,
  the page's own switch, weather, time at 30 px.
- **Into the Dashboard:** a tap anywhere opens Home; a tap on a card opens its page; Controls
  opens Controls; someone walking up opens Home or Controls, or nothing, as the screen is set.
- **Back to Ambient:** after a minute without a touch (30 s, 1 min, 5 min), or the Ambient item on
  the rail. A page the person holds (a pause in Photos, an open range) stays. On an iPad: Ambient
  only while it is on its stand.

## Screens

| Screen | Ambient | Approach | Dashboard Home |
|---|---|---|---|
| Ramka across the room | photo, Inside, Air by room, now on, playing; optionally turning through Climate, Air, Photos | the presence sensor opens the Dashboard | the room it hangs in, with its switches |
| Ramka near the sofa | the room large, its air and music, the photo, the other rooms | as above | the same |
| Wall panel by a door | as near the sofa, at the panel's size | often set to open Controls | the same |
| iPad in the hand | only on its stand | none: it opens when picked up and tapped | the room it follows |

Every screen keeps its own settings: placement, back to Ambient, approach, and the devices chosen
for its Controls. The Dashboard's pages and their layout are shared.

## Controls

- Controls lists only the devices chosen for this screen (Settings, or Studio). A lock or a garage
  door is left out unless someone chooses it.
- With no device chosen, the Controls entry and the rail item are hidden, and Home's switch card
  says so with a button to choose devices.

## Empty states

| Missing | Ambient | Dashboard |
|---|---|---|
| no room sensor | clock, weather from the weather service, the photo, what is on and playing | Climate, Air and Plants leave the rail; Home's climate and air cards say what is missing and offer Studio |
| no controllable device | no Controls entry | no Controls on the rail; Home's switch card offers to choose devices |

## Cards, type, colour, charts, motion

As in v12's design system, with these additions:

| Token | Size | Use |
|---|---|---|
| `--t-clock` in Ambient | 64, or 84 across the room | the time in the Ambient header |
| Ambient title | 34 / 500 | the date |
| Ambient pill | 20 / 500 | attention in Ambient |

- **Rotation is opt-in, per screen.** Off, Ambient is one screen for its placement. On, it turns
  through the chosen screens (Overview, Climate, Air, Photos; Calendar if chosen) every 20 s, each
  in Ambient's chrome: no rail, the larger header, the page's own view switch replaced by the
  Controls entry, a row of dots at the bottom. The alert pill and the clock stay in their place on
  every screen it turns through.
- Motion: entering the Dashboard slides the rail in; going back fades it out. Nothing pulses.

## Questions still open

- Should a tap on a reading in Ambient open its history in the Dashboard (this prototype), or show
  it in Ambient without the rail (the review's proposal)?
- Does the wall panel by a door want Ambient at all, or a dimmed Dashboard?
- Where does the first implementation live: as an opt-in layout of today's Ramka component, or as a
  revision of Classic in Frame Studio?

## Checklist for a new screen

- It is either Ambient (no rail, no controls) or a Dashboard page (rail, header in its order).
- Each card has one subject that does not change with state.
- Items of one kind are built alike, with data and without.
- Whatever needs a person reaches the pill and the rail dot, and nothing else is coral.
- Opening it switches nothing.
- It has an empty state for each source it needs.
- It works in Night and Day, across the room, near the sofa, on a wall panel and on an iPad.
