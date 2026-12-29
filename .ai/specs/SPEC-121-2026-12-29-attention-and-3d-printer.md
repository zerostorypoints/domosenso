# SPEC-121: what needs somebody comes from Appliances, and a 3D printer is one of them

Status: approved by the owner on 2026-12-29 (in the session's chat). Extends SPEC-101 and SPEC-111.

## Why

The overview's part "Devices that need attention" (`status`) reads the Status page's own dishwasher and printer tiles. A home whose machines are in the component
`appliances` therefore has the part greyed out, and a finished wash is told nowhere on the overview. Two mechanisms tell the state of one machine. A 3D printer is only in the older one.

## What

1. **The overview reads `appliances`.** A shortcut for each machine that is done, paused or in error, of the kinds that somebody has to empty or go to: washer, dryer, washer-dryer, dishwasher, 3D printer. What
   merely runs needs nobody. "Done" stays until the door was opened, where a door is known; else two hours. A tap opens the device's window over Ambient. What cooks, heats or plays is left out.
2. **The older source stays where it knows more.** Dishwasher Duty's question who unloaded stands for the same dishwasher's "done"; its fault or pause is told beside it. `status.printer` is used only while `appliances` has no printer. A home without `appliances` changes in nothing.
3. **`printer_3d` is a kind of `appliances`.** States: running (phase `prepare` or `print`), paused, done, error, ready, off, offline. Its default words are Bambu Lab's (`bambu_lab`, `print_status`). A cancelled print is no error. The printer says `failed` until its next print, so the fault ends when its door is moved, or after 12 hours. Its door may be opened
   during a print: only what happens to it after the end counts as emptied, and with a door left open "done" lasts two hours.
   `print` names its entities: `progress`, `remaining`, `layer`, `layers`, `stage`, `task`, `error`; all optional. The sensor passes their ids on, Ramka reads the values, so that no layer is a row in the history twice.
4. **Ramka shows it like the others**: percent, time left and layer on the page, its tile and in Ambient; the window has a tab *Print* (name, stage, the print history there is; the layer stands above, with the numbers) and, where buttons are named, pause, resume and cancel, held for a second. As with a washer, cancel is offered in a pause only.
5. **Its picture** is drawn by Codex in layers (cabinet, chamber, bed, head, print) and moved by code: the bed sinks and the vase grows with the real percent, the head travels over the last layer, and stands in a pause.

## Not

No camera picture, no start of a print, no temperatures of nozzle and bed, no filament. No phone message. No change to the Status page.

## Approaches

- **One source, the older one only where it knows more** (taken).
- Feed `appliances` machines into the Status page's tiles: the overview would work, but a machine would be described twice, once for each page.
- A page of its own for the printer: again two mechanisms.
- An icon instead of a picture: cheaper, and the only device of its size without one.

## The builder's calls

- `init` counts as ready, not as a run: after a restart the printer says it before the last job's end.
- `offline`, as a printer that lost its network, is "not heard of": a print goes on over it.
- After `failed` the next `running` is a new run, unlike a washer's alarm.
- Without `ends` the end is counted from `remaining`, from the moment that value came.
