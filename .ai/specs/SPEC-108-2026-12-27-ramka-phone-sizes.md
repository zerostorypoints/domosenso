# SPEC-108 Ramka NG at phone sizes

Status: direction and requirements decided by the owner on 2026-12-27; packages 0 and 1 are built (ramka 0.61.0), the others are proposed.
Base: ramka 0.60.0, energy 0.5.0 (both unreleased when this was written).

## Intent

Whoever opens Ramka NG on a phone can read every page and use it. The tablet on the wall stays as it is.

## Decisions

- Ramka NG is a dashboard of Home Assistant, so it can be opened on a phone and has to support its sizes.
- Pocket stays the app made for the phone. Ramka NG gets no design of its own for it and is not built for the phone first.
- Cards fit themselves to the width they get. Parts that cannot, get a compact form: the view switch of Energy and Weather and the
  room buttons of Appliances above all, which fill too much of a phone's screen today.
- The rules are in the design system, "Phone sizes". The problems, with evidence and cause, are in
  `docs/design/ramka-redesign/phone-review/README.md`; the numbers below are its.

- The menu is a bar at the bottom with four pages and "More" (the owner's choice). On its side a phone has 313 px of height, so the same five
  entries stand at the left. The four are the first of a fixed order that the home has: Home, Climate, Energy, Appliances, then Controls and the others.
- A phone is a card under 600 px wide, or under 440 px high and under 960 px wide (`formOf` in `core/context.js`). The card's height is the screen's
  less the bars, whatever it holds, so the form cannot swing.
- A `local` screen does not go back to Ambient by itself on a phone, unless that was chosen on it.

## Order of work

| # | package | solves |
|---|---|---|
| 0 | **Checks.** True phone widths in the browser check, by device emulation, with the rules of the design system; the tablet's shots compared before and after | guards the rest |
| 1 | **What every page shares.** One place that decides what counts as a phone; view switch and room buttons in one row; a header of one row with one bell; the page under Home Assistant's bar; no return to Ambient by itself; a rail that reaches every page, also on the phone's side; sheets that keep their title and × | 6, 7, 9-12, 18, 20-22, 30 |
| 2 | **Pages that cannot be read.** Climate, Status, Controls, Plants, Air, Calendar, Home | 1-5, 14, 19 |
| 3 | **Energy, Weather and Appliances.** "Today" two by two, the days of the weather as rows, the card of one machine, labels in the energy picture | 13, 15, 23-26, 31 |
| 4 | **The rest,** each when it is worth it: Back closes a sheet, the device window on the phone's side, small targets, swipes, Settings, Ambient's header | 8, 16, 17, 27-29, 32-34 |

Each package can be released alone. After package 2 every page can be read; look at it on a real phone before going on.

## Rules

- Compact rules stand under one attribute of the shell. A card of another component, which does not know the shell, uses its container's width.
- A difference on the tablet is a fault unless the package names it. Known: Status overlaps at 820 x 1180 today and will change.
- No new input. A home has nothing to do.

## Open

- Not checked on a real phone yet, nor in Safari's engine.

## Not included

- New pages or content for the phone, a start page of its own, or changes to Pocket. Pocket's two faults found by the review (its power figure
  with the component `energy`, and an open washer door shown as a safety issue) are fixed on their own.
