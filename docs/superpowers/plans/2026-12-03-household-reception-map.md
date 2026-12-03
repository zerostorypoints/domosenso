# Household reception map implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan. Steps use checkbox syntax.

**Goal** Show household BLE reception together on the plan with softly blended room proportions and rolling 60-minute and 24-hour ranges.

**Architecture** The NAS aggregates its existing checkpoint and publishes the optional SPEC-062 `household` attribute. Floorplan validates the aggregate and draws clipped SVG gradients in its existing BLE layer. The separate tablet HA mirrors the complete aggregate and Frame Pilot opens its existing Floorplan resource.

**Tech stack** Python Home Assistant integration, native ES modules and SVG, HA Lovelace and REST mirror.

**Spec** [SPEC-062](../../../.ai/specs/SPEC-062-2026-12-03-household-reception-map.md)

## Constraints and review focus

- Keep the existing checkpoint, sensor entity and per-watch views. A previous card or provider must continue to work.
- A completed minute counts at most once per tracked person. Verify ties, incomplete polls and changed membership.
- Validate roster keys, colours, windows and totals at the card boundary. Render only within a room and never map a person without a tracker to a room.
- Cover a short history, sparse BLE data, and selection of a room without evidence. Preserve site privacy and use fictional evidence for the framework.
- Website impact follows the catalog release. Record the new mode in the Floorplan upgrade notes and leave the recorder's initial editorial entry to the maintained website.

## Recorder

- [ ] Add failing tests to `tests/test_ble_reception.py` for rolling windows, multiple people, a no-source person, a tie, a missing minute and the partial current minute.
- [ ] Implement the versioned additive attribute in `History.report()`. Pass optional colour and untracked-roster settings through the config schema and sensor. Update the manifest, integration metadata and notes.
- [ ] Run the focused tests and the isolated HA BLE runtime harness. Verify a checkpoint written by the current production version works.

## Card

- [ ] Add a failing fixture-driven card test for both ranges, soft clipped gradients, the legend and exact selected-room values.
- [ ] Parse the optional field in a focused module and add its branch to the existing BLE toolbar and draw path. Keep room selection local in this mode. Translate the added labels in EN, DE and PL.
- [ ] Run card tests and catalog checks. Inspect the fictional map with multiple colours, both themes and tablet geometry.

## Adoption

- [ ] Validate versions, preserve the private NAS checkpoint and deploy only the recorder, roster and immutable Floorplan resource in scope.
- [ ] Prepare a configuration-only backup overlay for the tablet mirror and versioned card. Validate the configuration and use the Hue guard before and after restore.
- [ ] Compare actual windows and room totals on both HAs. Open both in Frame Pilot, verify the legend, selection and prior modes, retain the before backup and remove temporary device artifacts.
