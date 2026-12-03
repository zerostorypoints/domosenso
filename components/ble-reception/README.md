# BLE reception

The optional integration records the timestamped receiver histories that Bermuda returns for
selected devices. Floorplan renders the rolling day, with observed minutes as its default and a
switch to received reports. Several receivers can hear the same watch in a minute. The figures
describe radio reception, and cannot establish when someone entered or how long they stayed.

## Install

1. Enrol and identify each device in Bermuda first. Use timestamped remote Bluetooth receivers.
   Assign their Home Assistant areas in Bermuda and obtain the receiver selectors from Bermuda's
   diagnostics. The selector is usually the Bluetooth MAC. For an enrolled private device,
   use its `device_tracker` entity ID. The recorder resolves the current address through
   Bermuda on every poll. Keep IRKs in Private BLE Device.
2. Copy the folder [`custom_components/domosenso_ble_reception`](custom_components/domosenso_ble_reception)
   into HA's `config/custom_components/`. Use the same catalog revision as the matching Floorplan
   update. The catalog renderer does not copy custom integrations.
3. Add the example below to a local HA package or to `configuration.yaml` and substitute the actual
   selectors and area IDs. All selectors for one watch belong under the same stable key.
4. If a template sensor already provides `sensor.floorplan_ble_reception`, disable its YAML
   provider and use Settings → Devices & services → Entities to rename its registry entity before
   restarting. This keeps the old history and frees the expected ID. The recorder refuses to
   create a suffixed duplicate.
5. Run Home Assistant's configuration check, restart and verify the entity. It starts with
   `collecting` and publishes its first completed minute under `ready`. The Floorplan control is
   available on the Home Assistant instance that contains this sensor and the updated card.
   An independent Home Assistant instance needs the shared aggregate available on that instance.

```yaml
domosenso_ble_reception:
  retention_days: 14
  receivers:
    "02:00:00:00:00:10": living_room
    "02:00:00:00:00:11": office
  watches:
    watch_a:
      label: Alex
      selectors: ["02:00:00:00:00:20"]
    watch_b:
      label: Sam
      selectors: ["device_tracker.private_ble_device_demo", "02:00:00:00:00:21"]
      provisional: true
```

Keep this configuration private. Only configured display labels, area IDs and aggregates are
published. Reception from all configured receivers in one area is combined. Copies across
selectors for one watch on the same receiver are keyed by the same sample timestamp. An address
claimed by more than one watch is ignored until that conflict clears.
The `available` field means Bermuda returned a supported device record in the latest poll.

## Household map

For a stable colour, add a six-digit `colour` to a member's `watches` entry. Add members without
a BLE source under `untracked_people` with a distinct key, a `label` and optionally a `colour`.
They appear in the legend without receiving a room assignment. Homes can leave both options
unset. The report uses existing completed minute bins in overlapping windows of 60 minutes and
24 hours. The highest unique positive receiver count contributes one minute for a member.
Equal leaders and minutes without samples remain separate. Early or incomplete history is
flagged. These counts describe radio evidence and do not measure time in a room.

## Operation and rollback

- The recorder polls the explicitly selected watches every 10 seconds and persists one-minute
  buckets in HA storage. By default it keeps 14 days, with supported retention of 1–30 days.
  The public entity contains the last 24 hours of completed minutes.
  The latest completed minute is also available on each watch for the Floorplan mode that
  highlights the areas with the most receptions in that minute.
- Bermuda's history is capped. A busy receiver can overflow that history between polls. A poll
  gap, invalid samples or unavailable receivers can make the rolling map incomplete. The card
  shows a dash for a zero with insufficient coverage. Counts measure samples Bermuda exposes,
  and cannot measure the watch's over-air broadcast interval.
- The adapter uses Bermuda 0.8.7's in-process diagnostic handler and response shape. Keeping the
  call in-process keeps its selectors out of HA's service-call events. Check the compatibility
  of the scoped response after updating Bermuda. USB dongles that cannot supply
  receiver timestamps are excluded.
- You can exclude `sensor.floorplan_ble_reception` from the normal HA recorder to avoid duplicating
  the aggregates. The integration uses a private atomic storage file
  `.storage/domosenso_ble_reception`. Store a backup of that file before deleting history.
- To roll back, remove the `domosenso_ble_reception` configuration, remove its custom integration
  folder and restart. Preserve the storage file for reinstatement. If the template sensor was
  migrated, free its original entity ID and re-enable that template.

Run `tools/ble-reception-check.sh` from the catalog root to exercise startup, restart and collision
handling in isolated Home Assistant containers with a deterministic Bermuda service.
