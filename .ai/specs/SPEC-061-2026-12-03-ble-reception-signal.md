# SPEC-061 — Leading BLE reception rooms on Floorplan

Status: approved 2026-12-03

Source: the household BLE reception pilot and the request to select rooms using the
largest sample count in each window.

## Goal and placement

An opted-in home can see which room's receivers recorded the most samples for a selected
watch in the latest completed window. Home Assistant and Bermuda supply the reception
data. The existing collector already keeps one-minute counts per watch and room.
Floorplan adds a focused view of one window alongside the existing trailing-day totals.

## Devices, integrations and inputs

- Use Bermuda 0.8.7 and the same timestamped, area-assigned receivers as SPEC-060.
  Reuse the existing enrolled-watch selectors, 10-second poll, one-minute buckets and
  retention setting. The existing home YAML is sufficient.

## Collection and scoring

- Use the existing counts of deduplicated samples for the selected watch in the latest
  completed one-minute window. Multiple receivers assigned to one area contribute to that
  area's count.
- If exactly one area has the highest positive count, select it. If two or more areas tie
  for the highest positive count, show all areas with at least one sample in that window
  and distinguish the joint leaders from any other receiving areas. A tie among areas with
  zero samples produces no selection. All comparisons are independent per watch and minute.
- Show an empty window when no reception was recorded. Flag incomplete collection even
  when the window has a leader. The display describes receiver location and detection
  volume, which are affected by receiver coverage and radio conditions.

## Output, ownership and compatibility

- Keep the additive-only `sensor.floorplan_ble_reception` contract. Add an optional
  `devices[].latest_window` object with time-zoned ISO `start` and `end`, per-area
  integer `counts`, and a boolean `coverage_incomplete`. Publish only the most recent
  completed minute. Keep receiver selectors and individual advertisement records private.
- Add a “Most receptions” mode to the existing Floorplan BLE view. Show the window time,
  leader or tied leaders, and the counts of areas displayed under the tie rule. Carry the
  provisional identity message into this mode. Treat windows that ended more than 120
  seconds ago as stale. Older providers without this field retain the existing two modes.
- The recorder and card are shared catalog artifacts. The watch mapping and the read-only
  NAS-to-tablet transport belong to the installation. The local HA mirror already forwards
  `devices` as one attribute and must be tested with the additional nested field.
- The private checkpoint format stays compatible with upgrade and rollback. Existing
  minute counts already have the data this mode needs.

## Verification

- Verify that the recorder publishes the last completed minute only, includes coverage,
  and can produce the field using a checkpoint written by the prior recorder. Use the
  focused collector tests and isolated HA harness.
- Verify a unique winner, ties with and without a third area with fewer samples, empty
  and stale windows, incomplete coverage, and older providers in the Floorplan tests.
- Run the catalog checks. On the pilot tablet, compare the map with the NAS totals for
  the same minute and verify that the read-only mirror exposes the additional field.

## Out of scope

RSSI persistence and scoring, presence tracking, automations, and replacing Bermuda
area tracking.
