# SPEC-091 · Ramka NG Ambient rotation, Status and photo breaks

Status: draft, 2026-12-16. Source: owner request for M1.1-C and the [design](../../docs/superpowers/specs/2026-12-16-ramka-ng-ambient-design.md). Extends SPEC-072. Approval is pending.

## Goal and placement

Home Assistant owns device state, calendar, albums and the existing slideshow. Reuse its helpers and registry. The NG wall surface combines these into a readable loop with direct detail navigation and one optional album per pass. Different installations can use it with different sources. Keep actual album choices, timing and adoption in the home.

## Devices and integrations

No required new hardware, firmware, HACS component or service. Target the catalog's HA Container 2026.12.2 and the existing NG client. Reuse configured optional Status, calendar, photos, plants, media and timer sources. Existing screenshots and code establish the current behaviour only. The proposed behaviour has not been tested.

## Inputs and contract

No new installation input. Keep optional ng, screens, calendar, photo_dir and status_page. Add these per-screen HA settings, restored on restart. The first option is the default. Existing screens must get working defaults even when the NG seed flag is already on. Never reset other helpers or their values.

| Provides | Stability | Meaning |
|---|---|---|
| input_select.<prefix>_ng_<s>_photo_mode | stable | With NG and photos. separate (current shared slideshow) or interleaved (one album per local pass) |
| input_select.<prefix>_ng_<s>_event_preview | stable | With NG and calendar. follow_rotation (current behaviour), show or hide on Ambient Home only |
| input_text.<prefix>_ng_<s>_rotation | stable, additive values | Accept status when enabled and configured. Keep the photos token once, the 255-character limit, current initial list and opt-in rotate flag |

Use optional helper references photo_mode and event_preview in the rendered NG card. Missing or unknown values select the documented defaults. Settings writes only explicit user choices through existing HA services. No new role, API, device grant, cross-component entity dependency or custom event. Existing photos.index, albums, image and seconds plus configured Status and Calendar bindings supply the data. A denied source stays absent. Status shortcuts follow Status membership in the rotation and the screen's visibility rules.

Example for a fictional wall screen with rotation enabled:

    rotation = overview,climate,air,status,plants,photos,plan
    photo_mode = interleaved
    event_preview = show

## Artifacts, compatibility and notices

Managed by ramka: declare helpers in component.yaml and package template, render optional NG references, implement the shell, pages, settings and translated labels in English, German and Polish. Document defaults, upgrade and reversal in README.md and UPGRADE.md. Instance owners opt in via screen settings. Keep private photos and staging evidence outside the catalog.

Existing installations need no changes. No removal or semantic replacement of a stable surface. Keep Classic, existing manual slideshow, selection policy and scripts intact. The new mode is an independent view over indexed photos. Switching back to separate resumes the shared series at its current position. Before a version rollback select separate, restore the original list and preview choice, then restore the previous released configuration if needed. No Recorder or duty data migration.

No notice kinds, revisions, new attention policies, event acknowledgements or automated device actions. Shortcuts reflect existing state only.

## Verification and boundaries

Use render tests with and without optional sources, a seeded upgrade and a clean installation, catalog_check --strict, scoped card and browser checks, HA runtime checks including logs, and the scenarios in the design. Verify both photo modes, restored helpers, selection filtering, no slideshow interference, and the combined timer shell before release. No ESPHome changes. No automatic enablement, cross-screen synchronisation of interleaved pictures or new album editor.

Decisions for approval: helper names and defaults, local selection instead of advancing the HA series, the 2 + 3 split and the short-album rules. Implementation and release are separate.
