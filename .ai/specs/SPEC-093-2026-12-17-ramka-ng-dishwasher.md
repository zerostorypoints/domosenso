# SPEC-093 Ramka NG dishwasher panorama

Status: approved 2026-12-17 by the owner after an interactive prototype.
Extends SPEC-063 and SPEC-072.

## Goal and placement

Give a wall user a personal thank-you while keeping the cycle and monthly
totals visible. HA has no such wall view. Ramka owns the reusable presentation,
Duty still owns the actions, history and participants, and the home chooses
the messages. Classic retains its dialog and celebration.

## Inputs and compatibility

Optional `status.dishwasher.rewards` defaults to an empty map. Each local
person entity ID can select a scene and an optional plain-text greeting,
for example `person.alex: {scene: rockets, message: "Great job, Alex!"}`.
Scenes are rockets, sweets, rainbow and strength. Use a neutral thank-you
for an unknown or missing reward. This setting cannot add eligible people.
No migration, new entities, services, notices, devices or integration changes.
Existing Duty capabilities and HA time zone still apply. Only the managed
Ramka frontend and the instance inputs change.

## Behaviour and acceptance

Both NG entry points use the same cycle view. Show a reward only after
reading back the chosen person on the intended cycle. While sharing is
open keep pending credit separate. Use the monthly race as the only count.
Replay is local. A reduced-motion preference shows a still image.
Keep join, withdraw, empty, undo, measurement details, history and statistics.
An empty run has no celebration. No automatic switch to statistics.

Test double taps, failed reads, shared credit, empty runs and motion settings.
Check translations, rendering and Classic regressions. Inspect screenshots
on two isolated HA profiles including a remote entry with a local alias.
Website documentation can follow a tagged release. No release or deployment
is part of this change.

## Approved extension · monthly podium · 2026-12-17

On the NG statistics tab, show the leading participant's theme behind the
monthly results. Co-leaders share one level and one blended scene with equal
space for each. Keep competition ranks, recorded participation counts,
last-entry information and month navigation. Zero entries have no winner.
Use the existing scene map, with a neutral motif for unconfigured people.

Animate a change in the confirmed set of current-month leaders observed in
the open dialog, including entering and leaving a tie. Changing months,
opening statistics without a change and refreshing an unchanged leader
are not leadership changes. Never select statistics automatically. Respect
reduced motion and stop work on close. No persistent tracking or writes.
