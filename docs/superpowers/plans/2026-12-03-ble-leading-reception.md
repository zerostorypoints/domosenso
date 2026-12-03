# Leading BLE Reception Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans. Steps use checkbox syntax.

**Goal** Show the leading reception areas for the last completed minute in Floorplan.

**Architecture** The HA collector publishes one additional window per watch from its
existing checkpoint. The Floorplan card ranks the supplied area counts and expires
the displayed result locally. The tablet mirrors the nested device attribute.

**Tech stack** Python, Home Assistant, ES modules and Lovelace.

**Spec** [SPEC-061](../../../.ai/specs/SPEC-061-2026-12-03-ble-reception-signal.md)

## Collector

- [ ] Add a test in `tests/test_ble_reception.py` for counts and coverage from the
  last completed minute after loading a prior checkpoint. Run it before implementation.
- [ ] Add `devices[].latest_window` in the existing `History.report` using only
  the completed bucket. Verify it through the focused tests and HA runtime harness.

## Floorplan

- [ ] Add card tests for one leader, a tie with another receiving area, an empty or
  stale minute and a legacy provider. Run them before implementation.
- [ ] Validate and rank `latest_window` in the existing reception view. Add the
  mode, styles and translations in English, German and Polish. Test the full card.

## Integration

- [ ] Update the BLE contract and both component upgrade notes. Run the catalog
  checks. Website impact is deferred until the component versions are published.
- [ ] Verify the staged UI and the approved pilot rollout. Compare the same minute
  on the NAS and the local HA mirror. Verify the control path on Frame Pilot.
