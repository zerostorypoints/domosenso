# installation-diagram: upgrade notes

## 0.2.0

`switches` gives a switch a place: its lines then share one changeover contact instead of a contact each. `today` shows the day's kWh and what was
bought in each zone of the tariff (`sensor.energy_bought_by_zone_today` of energy 0.15.0) in a free place of the picture.

The Legend button moved from the top right to the bottom right: look whether a block of yours stands there. On a phone it has its own row under the diagram.

## 0.1.4

Nothing to do.

- A block with `level` (the battery) is filled from the left as far as it is charged.
- New and optional: `peak` on the solar panels' block, the most they can give in W, their rated power. The block then says how much of that it gives now, also 0 %, and is filled that far.

0.1.2 and 0.1.3 were never released.

## 0.1.1

Nothing to do. The card takes `far: true` for a screen that is read across the room: larger words, no Legend button. Ramka NG's Ambient
uses it (ramka 0.64.0); with 0.1.0 that screen has the card as on the page.

## 0.1.0

First version.
