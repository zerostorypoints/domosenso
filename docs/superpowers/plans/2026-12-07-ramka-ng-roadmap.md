# Ramka NG roadmap

**Spec:** `docs/superpowers/specs/2026-12-07-ramka-ng-design.md` (approved 2026-12-07).

The design ships in six phases. Each phase gets its own implementation plan, written once the previous
phase has run on the maintainer's home: what the home teaches changes the next plan. This file holds
the order, the scope and the exit criteria of each phase; the detailed plan of the first two phases
is `2026-12-07-ramka-ng-foundation.md`.

All phases: one feature branch `feature/ramka-ng` in the catalog, one pull request per phase into it,
the final pull request into `main` by the maintainer. No version bump or release without the
maintainer. Every phase ends with a dev render on the maintainer's home after a typed go-ahead
(production is the test instance) and a screenshot set posted for review.

| Phase | Plan | Scope | Exit criteria |
|---|---|---|---|
| 1. Spec | foundation, Task 1 | `.ai/specs/SPEC-072-2026-12-07-ramka-ng.md`: the `ng` input, new entities and their stability, the `_frontend` condition, the screen contract under NG, outputs and resources | the maintainer approves the spec |
| 2. Foundation and Ambient | foundation, Tasks 2–16 | input, per-screen helpers and automations, attention sensor, screen contract, NG and start dashboards, settings dashboard page, tokens and fonts, store and router, shell, Ambient far / near / empty with opt-in rotation, Settings page, start card, landscape and portrait, browser screenshot check | the wall Ramka runs NG Ambient for a week and switches back and forth through the start page; the iPad opens NG in both orientations |
| 3. Home, Controls, Climate, Air | written after phase 2 | Home per room, Controls (Switches with chosen devices, Plan through the hosted floorplan card, actions with confirm, timers with quick starts), Climate (custom widgets, pressure, 24 h / 7 days with outside band), Air (reading selector, 4 h / 24 h, trend events, rooms in order) | parity rows "controls, floor plan, climate, air" of the design's parity map pass on the home |
| 4. Music and Photos | written after phase 3 | Music pages (now playing, System, Room with HiFiSync), takeover as an Ambient music screen, the hosted `ambient-wave-card` visual with profiles, EQ, palette, strip sync, power meters, Up next where the player has a queue; Photos (series, albums, captions, Stay here, coming up) | music takeover and the visual behave as in today's Ramka; photos share the home's series |
| 5. Plants, Status, Calendar | written after phase 4 | Plants pages, Status tiles with sentences and sheets (power, dishwasher with Duty claim / history / podium, printer history, energy cost), Calendar with to-do, the attention sources these add | every status feature of today's Ramka reachable in NG |
| 6. Parity and polish | written after phase 5 | swipes and the pause hold, exit from the kiosk, preview views per NG screen, de and pl text review, assistant facts for the NG helpers, iPad stand behaviour, empty states on every page, the full screenshot matrix (every page × Night/Day × 1100×720, 1280×800, 1180×820, 820×1180) | the parity map has no open row; the maintainer decides on a release |
