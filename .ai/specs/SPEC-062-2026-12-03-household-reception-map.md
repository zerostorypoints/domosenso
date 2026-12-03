# SPEC-062 — Household reception map

Status: approved 2026-12-03

Source: household acceptance of the filled-room mockup, with a request for a softer rendering
similar to the Floorplan light map and validation against the existing BLE recorder.

## Goal and placement

Show all configured household members on one Floorplan in Home Assistant and in the Ramka plan
opened from controls. Switch between rolling windows of 60 and 1,440 completed minutes.
Each member has a stable, labelled colour. A room shows the distribution of BLE-attributed minutes
for that period. Home Assistant and Bermuda supply the evidence. Home Assistant has no joint
room-by-room view of this aggregate. Extend the existing shared BLE Reception and Floorplan
components. The household roster, colours, receiver assignments and tablet mirror stay in the
private home.

## Devices, integrations and inputs

- Reuse Home Assistant, the existing Bermuda 0.8.7 adapter, timestamped area-assigned
  receivers, configured device selectors and 10-second polling. No new device is needed.
- Each existing key under `watches` identifies one participant and keeps its current display label
  and selectors. Its optional `colour` is an explicit six-digit hex colour. An optional
  `untracked_people` map contains keys distinct from `watches`, each with a display `label` and
  optional `colour`. For example, Alex can have a BLE source and Sam can be in the legend
  without a source. Older configurations work without these fields.
- Unset colours are derived from each participant ID. A home can assign
  colours in configuration to distinguish its own participants. Existing Home Assistant person
  entities and trackers keep their current configuration.

## Aggregation and contract

- Use the existing deduplicated per-area sample counts for completed minutes. For each tracked
  member and minute, count one attributed minute for the area with the unique highest positive
  count. Equal positive leaders count as ambiguous. No positive count stays unattributed. The
  report indicates incomplete source coverage even when one area leads. Never extend a
  previous attribution into a gap, count one minute twice, or infer that a room was empty.
- Reuse the checkpoint on upgrade so the two time ranges can show history immediately. When
  collection began within a range, the report starts at the first available minute and exposes
  the shorter coverage. Flag a short window, a missing minute, a collection gap or an
  unverified historical roster as incomplete.
  The two windows share the same end boundary as the completed report.
- Keep the additive-only `sensor.floorplan_ble_reception` surface and add an optional
  `household` object. Its `people` list holds `id`, `label`, `colour`, `tracked` and
  `provisional`. Its `windows.hour` and `windows.day` hold ISO `start` and `end`,
  `coverage_incomplete`, and `people` keyed by participant ID. Each tracked participant
  has `minutes` by area ID, `ambiguous_minutes` and `no_sample_minutes`. A person without a
  tracker is in the roster and omitted from the aggregate. Selectors, addresses, timestamps of
  individual observations and raw advertisements stay private.
- The hour is a rolling 60-minute window and the day is a rolling 1,440-minute window, both
  excluding the current partial minute. Attribute strength describes receiver evidence. The
  map is not a measurement of a person's location within the room or a source of presence
  states or automations.

## Presentation

- Add a household mode to the existing BLE control. It selects all members together and shows
  the two ranges, the shared colour legend, and a distinct label for a member without a source.
  The single-watch diagnostic modes stay available with their existing behaviour.
- Fill the saved room outline with soft transitions between the members' colours. The relative
  widths represent their shares of attributed minutes in that room. Keep the graphic inside
  its polygon and keep walls, labels and the plan controls legible. Borrow the light map's
  soft visual treatment. The colours express the distribution within a room, with no inferred
  position on its left or right side. Selecting a room lists exact attributed minutes and shares.
- Distinguish rooms without a configured receiver from those without attributed minutes.
  Surface stale reports and incomplete coverage. Use the existing touch targets and room
  geometry. Keep the plan and legend readable on a landscape tablet without scrolling.

## Ownership, compatibility and rollout

- Shared changes live in the recorder and Floorplan catalog components. No change to the
  Floorplan document, tracker entities or existing report fields is required. Minute bins may
  record their roster as an additive checkpoint field. Previous checkpoints still load.
  A card with an older or static provider retains its existing modes. An older card ignores
  the new field. Document the additive field and upgrades in manifests, compatibility and
  component upgrade notes.
- The NAS still runs the only recorder. The private TCL HA read-only mirror must also forward
  the `household` attribute. Frame Pilot uses the existing Ramka controls and does not need an
  Android release for this view.
- Website impact: describe the released Floorplan mode in the catalog once the version has a tag.
  The recorder's first public entry is editorial work, separate from the generated tag update.
  PR evidence uses fictional data. Screenshots and data from the actual rollout stay local.

## Acceptance

- Verify hour and day boundaries, unique winners, ties, absent samples, short history, and upgrade
  from a previous checkpoint. Test aggregation, compatibility and absence of private selectors
  with synthetic inputs and the isolated HA recorder harness.
- Verify simultaneous colours, stale and missing data, tapping a room and switching periods on
  the card, including old providers. Inspect light and dark previews at tablet size.
- In the private installation, compare both report ranges and the room totals between NAS and
  TCL. Open both ranges in Frame Pilot and verify at least one room with attributed minutes
  against the real aggregate. If one range has no samples, record that limit and verify its
  explicit empty state. Confirm the existing BLE diagnostics and ordinary plan still work.
