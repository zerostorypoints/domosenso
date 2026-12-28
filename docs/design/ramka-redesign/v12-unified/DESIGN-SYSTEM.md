# Ramka design system (v12)

The rules the v12 prototype follows, and that every Ramka screen should follow. They come from a
review of v11, which had grown four layouts for one product. Prototype:
[prototype.html](prototype.html).

## The review of v11

| What v11 did | Why it breaks the product | v12 |
|---|---|---|
| Photos between bars covered the rail, had its own two bars and returned to Home on any tap | A second layout with its own way of moving around; a person who learned the Ramka had to learn it again | Gone. Idle turns the same pages as today's rotation, each in its own layout; a page with a photo shows it in a card |
| Home across the room had no header: the clock was inside the photo, the weather in a third place | Time and weather moved between screens | Every screen has the same header: time and weather always top right |
| The top card on Home was "the one alert": Office CO₂ now, the inside temperature when calm, the wind when there was a warning | The card's content changed by state, so a place on the screen did not mean one thing; the office only got there because it was the demo's alert | Cards have fixed content. Attention is a pill in the header, the same on every page |
| Alerts appeared in five ways: a red card, a red strip, a red bar, a red page title, a warning button | Five ways to say one thing | One pill in the header, a dot on the rail, and the reading itself in coral where it always is |
| Wind and timer pills at two positions, hidden on some pages | Running things appeared in different places | One toast stack, bottom right, on every page |
| Card headers came in two kinds (an icon chip with title, or a bold title with a grey note) | Two anatomies for the same thing | One card header: title, a grey note, a chevron when the card leads somewhere |
| 14 sizes for numbers (38, 44, 56, 72, 84, 110 px and more) | No hierarchy you could learn | Five value sizes |
| Air sorted rooms worst first | The rows moved when a reading changed | Rooms in one fixed order everywhere (Home, Air, the strip near the sofa) |

## Principles

1. **One shell.** Every screen, Home included, is the rail, the header and a grid of cards. Idle,
   placement and theme change what is in the cards and how large it is, never where things are.
2. **A place means one thing.** A card shows the same subject every time it is drawn: the Air card
   on Home is CO₂ by room in a fixed order. Content does not swap because something else became
   worse. What changes is the value and its colour.
3. **Attention has one voice.** Anything that needs a person is a coral pill in the header (always
   first on the right), a dot on the rail item of its page, and the reading in coral in its own
   card. Nothing else turns coral.
4. **Placement scales, it does not rearrange.** Across the room, Home shows fewer, larger things
   and the clock grows; near the sofa, Home is the room the Ramka hangs in. The header, rail and
   card anatomy stay.
5. **The photo is content, not chrome.** The cinematic accent is a photo card with its caption (the
   same frame as the Photos page), never a background behind controls or text.
6. **Colour is state.** Tungsten amber means on (a light, a running machine, the selected page).
   Coral means needs attention. Plants use green, grey and amber, never coral. Everything else is
   neutral.
7. **Same gesture, same result.** A tap on a card with a chevron opens more about it: its page if
   it has one, otherwise a sheet. A tap on a tile switches it. A segmented control switches a view
   or a range. The rail goes to a page. There are no hidden taps.
8. **Same kind, same form.** Things of one kind (rooms, devices, meters, people) are built alike wherever
   they stand side by side or one after another: the same parts in the same places, the same size, weight
   and indent, the same tap. Only the data differs. What is not known is "—" where the value would be,
   and a state changes the colour, never the build. There is no shorter form for the one that has less to
   say: its parts are not folded into a small line of text and not left out. A list that gets too long is
   shortened by one rule for all of its items. A page may show one of them larger by such a rule (what works
   now), never because more is known of it, and a reading keeps its place beside the name or the state.
   *The case it comes from:* in the list of rooms a measured kitchen had a row for each of its devices,
   while the bathroom beside it, with nothing measured, named its devices in small print under its name.
   *The sign in the code:* a second branch that draws an item of the same list, chosen by whether it has data.

## The shell

```
┌──────┬──────────────────────────────────────────────────────────────┐
│ rail │ Title   a sentence of state        [attention] [switch] ☁ 21:13 │  header, 56 px
│ 84px ├──────────────────────────────────────────────────────────────┤
│      │                                                              │
│ Home │   cards on a grid, gap 14 px, page padding 16 px             │
│ ...  │                                                              │
│      │                                                     [toasts] │
│ Set. │                                                              │
└──────┴──────────────────────────────────────────────────────────────┘
```

- **Rail:** icon and label for each page, the current one in a chip with an amber icon, a coral dot
  where something needs attention. Settings sits at the bottom.
- **Header:** title on the left, which is the page's name, the same as its label on the rail. Next
  to it, one sentence of state: what is true now ("Two rooms lit, the awning is in"). The right side
  always holds, in this order:
  1. the attention pill, when there is something;
  2. the page's own view switch (Switches/Plan, 24 h/7 days), when it has one;
  3. weather;
  4. time.
- **Toasts:** bottom right, stacked. They show running things and what an automation just did (a
  timer, "Awnings rolled in"). Toasts never need an answer.
- **Sheets:** centred over the page with the page dimmed behind. They hold details of a thing
  without its own page, and the attention list. Close them with ×.

## Phone sizes

Ramka NG is a dashboard of Home Assistant, so anybody can open it on a phone. It is designed for the tablet on the wall,
and **every screen must stay readable and usable on a phone** (the owner's decision on 2026-12-27). It is not designed for the phone first:
the look, the pages and their content are the same. The app made for the phone is Pocket.

**One screen, fitted.** A card fits itself to the width it gets (container queries), not to a device. Only where a part cannot
shrink and stay useful does it have a compact form. That form is the same part with the same choices and the same result, drawn smaller.

| Part | Wide | Compact |
|---|---|---|
| view switch in the header (Energy, Weather) | beside the title | one row that scrolls sideways, the chosen view in sight, the cut edge showing that there is more |
| buttons that choose a room (Appliances) | a row, or rows of equal ones | the same one row |
| header | title, sentence, pill, bell, switch, weather, time | one row of title and one bell with its count, then the sentence, then the switch; the phone has its own clock |
| rail | icon and label at the left | every page within two taps, upright and on its side; at most a seventh of the width, or of the height |
| row of tiles | side by side | two by two, or one per row; never narrower than what they say |
| list with names and values | columns | one item per row, the name first |
| chart | beside its list | under it, at least 180 px high; fewer labels, not smaller ones |
| sheet | centred card | the screen's width; its title and × stay while it scrolls |

What holds at 360 to 430 px of width, and on its side at 844 × 390:

1. **Nothing is lost silently.** A name and its value are both readable or the item moves to a row of its own. A value is never cut: “300 W” may
   not read “3”. A name may end in “…” when enough of it stays to tell it apart. What does not fit in number says so (“+2”).
2. **The content comes first.** Header and switches take at most a fifth of the height below Home Assistant's bar.
3. **The page scrolls, once.** Rows keep their natural height instead of sharing the screen's. No list scrolls inside a page that scrolls, and nothing
   scrolls sideways but a switch, a map or a diagram, which show that they do. A new reading never moves what is being read.
4. **Touch.** A target is at least 44 × 44 px (`--h-ctl`), and targets never overlap: a tap does what the label under the finger says.
5. **Text** is drawn at 12 px or more, also inside a picture that shrinks; the rail's label may have 11, a diagram that scrolls in itself 10. What is read first keeps its `--v-*` token, one step smaller at most.
   This is the one exception to “a restyle never makes a value smaller”: a phone is held in the hand.
6. **The edges.** The page fits under Home Assistant's bar and inside the safe areas, and starts at its top when it is opened.
7. **A drawing opens over the whole screen.** What is drawn wider than a phone and is lost in pieces (the home's wiring, a floor plan) has a button
   that opens it whole, lying on its side when that shows it larger; it is moved and enlarged with the fingers and with buttons. `shell/zoom.js` does it.
8. **It stays where it was put.** On a screen that several devices open (`local`) a phone does not return to Ambient by itself.

A compact form changes nothing on the wall: the tablet's shots are compared before and after. One place decides what counts as a phone; no
page has a width of its own for it. Appliances, Music, Settings and most of Energy already fit; what does not yet is listed, with its
cause, in the [phone review](../phone-review/README.md), and the order of work in SPEC-108. A new screen has no such grace.

## Attention

| How many | The pill says | A tap |
|---|---|---|
| none | hidden | |
| one | its icon and a short name ("Office CO₂ 1240", "Wind warning") | goes to its page, or opens its sheet when it has no page |
| more | "2 need attention" | opens the list, in the order things started, each with a button to its place |

The pill is identical on every page. The page that holds the problem marks it in place: the value
in coral, the sentence under the title.

## Cards

- **Anatomy:** a header line with the title (18/600), a grey note (14), and on the right a legend,
  a tag or the chevron. Under it the value, then the chart or list.
- **Media cards** (music, photo) let the picture be the header: cover or photo, then title and
  artist or caption and date.
- **Radius:** 22 px for cards, 14 px for controls inside them, a full pill for chips and toasts.
- **Elevation:** one shadow for cards; sheets and toasts sit higher. There are no borders, except
  the selection outline.

## Tiles and charts

A page of readings is a row of tiles over one chart card, as Air's. Start a new one from it. The Weather page is the
one that keeps its far view near the sofa too: large, centred, a glance across the room. It shares the rest below.

- **Seen from a few steps away first.** A restyle never makes a value smaller or takes a reading away; when a page has to
  choose between looking like its neighbours and being read from there, it is read.

- **A tile begins at the left** (not Weather's): a grey or plain label at `--t-ctl` to `--t-body` size, its icon at the right end; the
  value under it (`--v-m`, in a dense row `--v-s`) with a small grey unit; then a thin bar, a spark or one line of facts.
- **The chosen tile** has a 2 px outline in `--text`, whatever its content's colour.
- **Between tiles and cards** there is `--gap`; the corners are `--r-grid`. Neither is a share of the screen.
- **A chart** has its axis at the left in the unit itself (kW, °, %), with two to four round steps and hairlines; a limit
  is a dashed line with its value on the axis. A legend stands at the top, and only where the axis does not say it.
- **A state may light a tile's corner:** a soft light from the top left (85 % × 75 %, gone at 70 %), in the state's own
  colour of the palette. The sky's: sun `--s2`, clouds `--muted`, rain `--s1`, snow `--out`, fog `--faint`, a storm `--s1`
  towards `--alert`. A mixed state has its second colour beside the first. The text on it keeps its colour.
- **Room goes to what is read,** not to what fills it: a chart that needs a look gives way to the list beside it.

## Type

The default is Geist, bundled with the Ramka. A home can pick another redistributable font; it is
loaded from the Ramka's own files and makes no outside request.

| Token | Size | Use |
|---|---|---|
| `--v-hero` | 96 / 200 | the one lead value of Home (inside temperature, the room's temperature) |
| `--v-l` | 64 / 300 | a card's main value (CO₂ near the sofa, the dishwasher's minutes) |
| `--v-m` | 48 / 300 | values in a row of equals (rooms, status tiles, the date in Calendar) |
| `--v-s` | 32 / 300 | values in small cards and secondary values (outside, timer, volume) |
| `--v-xs` | 24 / 300 | values in lists |
| `--t-clock` | 30, or 40 across the room | the time in the header |
| `--t-h1` | 30 / 500 | the page title |
| `--t-title` | 18 / 600 | card titles |
| `--t-body` | 16 | text |
| `--t-sub` | 14 | notes and units |
| `--t-cap` | 13 | chart axes |

Numbers use tabular figures. A unit is smaller and grey, next to its number. A page has at most one
value at `--v-hero`.

## Colour

| Role | Night | Day |
|---|---|---|
| background | `#18191C` | `#E7E9EC` |
| card | `#232428` | `#FFFFFF` |
| chip, control | `#303136` | `#EEF0F3` |
| text, muted, faint | `#F4F3EF`, `#9D9FA7`, `#6C6E76` | `#1A1B1F`, `#646872`, `#7A7D85` |
| on (tungsten) | `#FFB25B` | `#B8650A` |
| attention (coral) | `#FF6257` | `#D63B2F` |
| good (plants, air words) | `#6FCF97` | `#1E9E5A` |
| series | blue, yellow, teal, light blue for outside | the same, darker |

The theme is chosen by hand, as today. A light or dark theme changes tokens only.

## Placement and idle

- **Across the room:** Home holds the photo, Inside (a hero value, outside beside it, a 24 h line),
  Air (CO₂ by room on one scale with the 800 and 1200 ppm marks), and what is on now and what is
  playing. The clock grows to 40 px on every page.
- **Near the sofa:** Home is the room the Ramka hangs in: its climate with the day's line and the
  outside under it, its air, its music, its lights and blinds. The other rooms sit in one strip, in
  fixed order.
- **When nobody uses it:** the pages turn, as in today's ambient rotation, each in its own layout.
  Two other choices are staying on Home, or Photos only, which is the Photos page. No separate idle
  layout exists.

## Charts

- They are drawn at their real pixel size, so text and lines are never stretched.
- Outside temperature gets its own band under the inside, on the same time axis; there is no
  second scale on one chart.
- Limits are dashed lines with their names. The last value ends in a dot.
- Events that explain a curve (a window opened, an oven on) are written on the axis where they
  happened.

## Motion

- Only what a person did moves: a sheet rises, a tile fills, a page changes.
- Idle pages change with a slow cross-fade.
- Nothing pulses or blinks, attention included.

One meaning is added by the Energy screen: a price is never coral, except while the home buys dear electricity.
Then the price, what runs on it and the light in the picture's corner are coral, to be seen from across the room.

## Words

A screen is read in passing, from a few steps away: it shows, it does not tell.

- **Nothing is said twice.** No sentence repeats what a number, a bar or an icon on the same page already shows.
  The one sentence of state in the header is the page's only sentence; an empty or broken state may add one.
- **A label is one to three words:** “clouds 40 %”, not “clouds cover 40 % of the sky while the sun is up”.
- An icon that is understood needs no word beside it; its name goes to `aria-label`.
- A unit stands once for a chart, not explained (“kWh”, not “kWh in each hour”).
- Before adding a text, take it away and look: if nobody would miss it, it stays away.

## What is checked

`components/ramka/cards/ng/design/look.test.mjs` reads the CSS of every page and widget, and of every card
another component lends to a page (Energy, the floor plan), and fails when a text's size is not a token, a
value is not light (200 to 300), a weight above that is not a whole hundred, or a state colours a surface instead of the value or a thin mark.
A value is a text sized by `--v-*`, also through a property of the card's own, or by the screen from 4 % of its width
or 5.5 % of its height on (`cqw`, `cqh`): a full-screen page that grows with the screen keeps the same weights.
What was there before the check is listed in it and may only shrink. `tools/ramka_ng_phone_check.mjs` opens every page at
true phone sizes in Home Assistant's frame and holds the rules of "Phone sizes": the shell has to pass, what a page still breaks is listed there and may only shrink. With `--tablet` and `--diff` it compares the wall before and after. The rest of this page is for the eye:
put the new screen's shot beside Climate's and Air's.

## Checklist for a new screen

- It uses the shell: rail, the header with the right side in its order, cards on the grid.
- Each card has the header line: title and grey note, then the value, then the chart or the list.
- Each card has one subject that does not change with state.
- Items of one kind were put side by side, the one with the most data and the one with none: the same parts, places and type (Principle 8).
- Whatever needs a person reaches the pill and the rail dot, and nothing else is coral.
- Every number takes a value token, and the page has at most one hero.
- Its shot was put beside Air's and Climate's: tiles, chosen outline, axis, corners and gaps are the same (Tiles and charts).
- Every text was taken away once, and only what was missed came back (Words).
- Every tappable card shows the chevron.
- It was looked at on a phone, 390 × 844 and 844 × 390: everything readable, nothing overlapping, every target 44 px (Phone sizes).
- It works in Night and Day, and across the room as well as near the sofa.
