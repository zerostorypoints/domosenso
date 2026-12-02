# BLE reception recorder implementation plan

Implement [SPEC-060](../../.ai/specs/SPEC-060-2026-12-03-ble-reception-recorder.md) in the catalog's
existing worktree. The recorder ships as an optional HA custom integration configured by the
installation. Component documentation covers the manual copy and a fictional configuration.
Website impact is limited to the catalog listing and generated data. Release and home rollout
have their own approval.

- [x] Verify the Bermuda response contract. Add failing Python tests for scoped device parsing,
  timestamp-based de-duplication, the restart and new-clock cases, retention, two scanners in
  one area, and missing data. Implement a pure history module, then rerun the focused tests.
- [x] Add the HA integration, persistent storage and the polling lifecycle. Test setup and
  restart in independent HA containers with a deterministic Bermuda source. Also exercise the
  released Bermuda diagnostic shape, and report what remains for live watches.
- [x] Add catalog metadata and the Floorplan minutes view. Test both current and static sensor
  data, incomplete coverage, and touch navigation. Run the catalog checks and prepare the diff for review.
