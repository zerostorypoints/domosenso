# SPEC-102 The installation diagram

Status: approved 2026-12-26 by the owner.
Base: to be released with energy 0.3.0 and ramka 0.56.0.

## Intent

The Energy page shows a simple picture, the same for every home. Some homes are wired in a way it cannot tell: two
inverters, panels switched between them by hand, a second meter, circuits a battery keeps alive in an outage. Whoever
knows their installation wants to see it as it is. Every such home differs, so the picture is drawn from a
description the home keeps, as the floor plan is.

## Goals and limits

1. One diagram: the blocks, the lines, what flows where now and from which source.
2. A calculated or estimated value never looks measured. What is not known is said, not guessed.
3. Optional: a home that does not ask for it sees nothing of it. Nothing of a home in the component.
4. No editor on the screen; the description is made so that one could write it. No switching, no protection, no
   wiring plan for an electrician.

## Decisions

- **The description is the component's inputs**, checked at render (unknown keys, lines to no block, two blocks in one
  place, sums that refer to themselves). It reaches the card as an attribute of `sensor.installation_diagram`, not as
  a file under `www/`, which is served without a login. That sensor is not recorded.
- **A block with a power is a sensor** `sensor.installation_<id>_power`, so that it has a history. Signs as in SPEC-100.
- **Colours follow each phase.** Pooling them would paint circuits on L1 in the colour of a battery that feeds L2. Only
  an inverter mixes all that enters it. A ring or a missing reading gives no colour; a few watts backwards close no ring.
- **Shape and symbol say what a block is, colour says where the electricity comes from.** The signs follow IEC 60617, with a
  pylon, a panel and a house where the standard's sign says nothing to a layman; every block also has its name in words.
- **One wire per phase where the description asks for it** (`wires: true`): each with its own flow, colour, arrow and contact, so that
  the picture can be compared with the wiring. Wires of one phase meet at a junction; a dot stands where three or more do.
- **Wires pass through a meter from north to south**, never from side to side, and a bus of three wires below them joins two
  meters, as in a cabinet. A dot also marks where a wire of the bus turns into a drop.
- **A current transformer** (`ct`) is a ring on the wire it measures, with its name beside it; it is optional.
- **An arrow on every line that carries something** says the direction also in a still picture and with reduced motion.
- **A switch nobody measures** is concluded from which of its lines carries power; none or several: not known.
- **An outage** is what one named entity says. Then grid, meters, loads, junctions and inverters without `backed_up` are
  without power and count as 0 W, so silent meters do not take the colour from what the battery feeds.
- **Lines carry no number**; a block's panel lists its lines with power and shares. Its rows follow from the
  description alone, so their number never changes with the flow; a row without a value now shows a dash.
- **A block is filled as far as it is full**: the battery by its `level`, the panels by how much of their `peak` they give now. The fill
  is the block's own pale tint and the empty part has none, so that a full block looks as every block did before.
- **The legend is behind a button** and opens in the same panel, so that it takes no room from the picture.
- Ramka hosts the card as the Energy page's view *Installation* with the input `installation_diagram`.

## Acceptance

Tests cover night, sun on either inverter, a battery on one phase, charging from the grid, an outage with silent
meters, missing readings, rings and switches; the browser check covers five moments at six sizes. Still to be seen in
a home: the estimate of an unread inverter against a sunny day, and a real outage.
