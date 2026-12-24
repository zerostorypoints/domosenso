# SPEC-099 Ramka NG Energy page

Status: approved 2026-12-24 by the owner after an interactive prototype.
Extends SPEC-072.

## Goal and placement

Say at a glance which source feeds the home: the sun, the battery or the grid,
now and at each moment of the last day or week. Home Assistant's Energy dashboard
counts energy per hour and meter and has no view of the source at a moment. A
second home with an inverter needs the same page, so it is Ramka's and not a
home's local layer. It is read only.

## Input

Superseded before its release by SPEC-100: the readings are inputs of the component `energy`, and
Ramka's input is `energy: true`. The rest of this section describes the prototype.

Optional `power_flow`: `home`, and at least one of `solar` and `battery` (power
sensors with statistics); `battery_positive` (`discharging`, the default, or
`charging`), `battery_level`, `grid`, `status_sources` and `today` {`used`, `solar`, `bought`, `sold`}.
Without it the page, its rail entry and its id in the screen contract are absent.
No new entities, helpers or services. Classic is unchanged.

## Behaviour

- The home takes the sun first, then the battery, and the grid gives the rest.
  Charging the battery from the grid and the inverter's losses are not the home's use.
- The chart stacks the use by source; a band under it shows the main source.
  A time without readings stays empty.
- A configured reading that is missing gives no split, never a guess.
- The source colours are the theme's three series tokens, the same everywhere.
- The Status page's tiles of the same readings chart the last 24 hours: the home's
  use stacked by source, any other line in the colour of the main source of its time.
  With `status_sources` four tiles lead the page: the main source with its band, and
  what the home takes from each source. They need no entities; a tap opens Energy.
  The chart fills the tile under its value; a line at its top names the value it is
  scaled to, the day's highest (100 % for the battery's level).
  With only such tiles the page's sentence names the main source. Other tiles and
  homes without the input keep today's look.
- One statistics call per span at most every five minutes, shared by the cards.

## Tests

The split with charging, export and losses; the battery's sign; units; the main
source and since when; gaps; the day's shares; one shared call; the tiles' roles
and colours; the page absent
without its input; the render's checks. Screenshots in both orientations and themes.

## Open

Nothing. The Ambient rotation shows the picture of `energy-now-card` as its page `energy`.
