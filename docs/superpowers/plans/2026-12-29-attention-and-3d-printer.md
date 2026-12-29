# Attention from Appliances, and the 3D printer: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** the overview tells which machine needs somebody by `sensor.appliances_*`, and a 3D printer is one of these machines, with its picture.

**Architecture:** `appliances` gets the kind `printer_3d` in the rules it has. `appliance-data.js` gets the printer's readings and `needing()`; the overview's shortcuts and the window read only that. The picture is one more branch of the moving and the still one.

**Tech Stack:** Jinja templates rendered by `tools/domosenso_render.py`, pytest; ES modules with `node --test`.

**Spec:** `.ai/specs/SPEC-121-2026-12-29-attention-and-3d-printer.md`

## Global Constraints

- Versions: appliances 0.12.0, ramka 0.82.0; texts in `en`, `de`, `pl`; nothing of a real home in this repository.
- A home without a printer and without `appliances` renders and shows the same as before.

## Review Focus

1. A failed print, then a new one: a new run with its own start (Task 1).
2. A cancelled print whose error clears while `failed` stays: no error comes back (Task 1).
3. The printer drops off the network in the middle of a print and is back: the same run (Task 1).
4. Percent, layer or end missing, unknown or unavailable: no "NaN", no empty bracket, no dash in the place of a name (Task 2).
5. A dishwasher in both sources, or nothing left to show: one shortcut, and no empty row on the overview (Task 3).

### Task 1: `printer_3d` in the component

**Files:** `components/appliances/templates/{package.yaml.j2,_machine.jinja}`, `component.yaml`, `translations/*`, `README.md`, `UPGRADE.md`; test `tests/test_appliances_render.py`

**Produces:** `sensor.appliances_<id>` with `kind: printer_3d`, `phase: prepare | print | null`, attribute `print: {entity, progress?, remaining?, layer?, layers?, stage?, task?, error?}` (entity ids).

- [ ] Tests: refusals (`power`, `starts`, `buttons.start`, `print` on a washer, an unknown key of `print`), a print from `idle` to done, Review Focus 1 to 3, `init` then `finish` is no run
- [ ] Implement, all of `tests/test_appliances_render.py` passes, commit

### Task 2: its words in Ramka

**Files:** `widgets/{appliance-kinds,appliance-data}.js`, `shell/icons.js`, `cards/lib/printer.js` (export `minutesOf(reading)`), `translations/*`; tests beside them

**Produces:** `printOf(ctx, m) -> {percent, layer: [n, all] | null, stage, task}`; `m.ends` also from `remaining`; `progress(m, now)` by the percent.

- [ ] Tests for lines, numbers and display in each state and Review Focus 4; implement; commit

### Task 3: the overview

**Files:** `widgets/appliance-data.js`, `pages/{ambient-status,ambient,status}.js`

**Produces:** `needing(ctx, now) -> machine[]`, `needsUntil(ctx, now) -> ms | null`; `hasMachines(ctx)` in `ambient-status.js`

- [ ] Tests: done, paused and error are there, running and a kettle are not; the two hours; the door; a tap opens the window; Review Focus 5; Settings no longer greys the part out; implement; commit

### Task 4: the window

**Files:** create `widgets/device-print.js`; `widgets/device-aspects.js`, `widgets/device-control.js`

- [ ] Tests: the tab is there only for a printer, its history opens `openPrinter`, "Cancel print"; implement; commit

### Task 5: the picture

**Files:** `art/appliances/printer-*.webp`, `geometry.js` (by the home's `pack.py`), `design/appliance-motion.js`, `widgets/{appliance,appliance-still}.js`; tests beside them

- [ ] Look at Codex's pictures beside the family, pack them; scenes `print` and `plate`; the bed and the cut of the vase by the percent; motion `calm` and `still`; screenshots; commit

### Task 6: the whole

- [ ] README, UPGRADE, COMPATIBILITY; versions; `tools/check-all`; screenshots of overview, page, window, by day and night; one independent review of the branch
