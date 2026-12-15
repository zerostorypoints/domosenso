# SPEC-090 · Ramka air sources

Status: approved 2026-12-15

Source: maintainer-approved [M1 design](../../docs/superpowers/specs/2026-12-15-m1-air-sources-design.md)
and [implementation plan](../../docs/superpowers/plans/2026-12-15-m1-air-sources.md).
Extends [SPEC-042](SPEC-042-2026-11-07-ramka-air-rooms.md) and preserves
[SPEC-032](SPEC-032-2026-11-03-assistant-source-parity.md).

## Goal and placement

HA already supplies areas, devices, entities, state, authorization and history.
Ramka carries a selected measurement across NG Air, chart and Ambient. Any home
with two stations in one room needs this distinction. An installation owns its
assignments. Frame HA answers an independent authorized request for the same
source or explains that the source cannot be established.

## Devices and integrations

Use existing HA sensor entities. A CO₂-only station and a station without CO₂
are both valid. Ruuvi Air and M5Stack Unit CO2L remain examples. No new model,
firmware, HACS package or app is required. Enable optional entities in HA only
when desired. HA minimum 2026.9, test on Container 2026.12.2 with fictional
data. Recorder and History are optional for current readings.

## Inputs and validation

The Ramka `air` input is additive-only. Its mapping and list forms and the
shared home schema keep their meaning. An explicit Ramka input wins over shared
rooms. Each list item may add `station`, a string matching `^[a-z0-9_]+$`,
unique within this Ramka profile. Omit it by default. Use it to distinguish
ambiguous groups. It grants no access and sets no preference.

```yaml
air:
  - {label: Window, room: office, station: window, co2: sensor.office_window_co2, pm2_5: sensor.office_window_pm, score: sensor.office_window_score}
  - {label: Desk, room: office, station: desk, pm2_5: sensor.office_desk_pm, voc: sensor.office_desk_voc}
  - {label: Bedroom, room: bedroom, co2: sensor.bedroom_co2}
```

Reject a mapping-level key, null, wrong type, empty or invalid key, duplicate
keys or an entity assigned to different groups by an explicit assignment.
Report the input path, both paths on a collision, and how to correct it.
Preserve the prior profile on failed validation. The renderer carries the
declared room or null, label, optional key and exact channel references.
It cannot verify live registry metadata.

## Selection and evidence

1. Scope identity to HA connection, user and profile. Prefer an explicit key,
   then a uniquely verified device, then an unambiguous configured group
   identified by sorted metric/entity pairs. A label, position or sample value
   cannot establish identity. Re-evaluate on membership or registry changes.
   A board may support disjoint keyed groups. Block conflicts found at runtime.
   Split verified devices in legacy mixed groups and isolate uncertain channels.
2. Resolve HA entity area before device area. A maintained room (including an
   inherited one) suffices when HA has no area. Different area and logical room
   keys require a verified mapping. Missing or conflicting evidence preserves
   source readings without room claims. Layout and attention keys stay separate.
3. Resolve only a permitted exact selection or unique candidate for the requested
   metric. Offer labeled choices for competing sources. Keep the choice within
   this screen session across Ambient and range changes. Reload resolves again.
   Missing capability means no tile. Unavailable means a gap. No silent switch.
   Only the producer's score, unit, limits, time and matching events may follow it.
4. Use HA source history for 4 h and 24 h. Room attribution needs a verified
   binding start. Without one label the history by source. Break continuity
   on replacement. Keep live readings usable if history is disabled. Invalidate
   choices, caches and pending responses when binding or access changes.
5. Screen visibility affects that view alone. Endpoint exclusion affects that
   endpoint. Recheck HA permissions before returning results. Preserve `air.v1`,
   subject IDs and existing grants. Emit one applicable policy per distinct
   metric, entity and unit using the active threshold helpers. A policy never
   creates a subject. Missing policy allows an authorized reading without a
   rating. Stale, restored, invalid or ambiguous evidence cannot justify current
   room claims. A generated subject ID cannot establish a room.

## Provides, consumes and ownership

No new provided entities, events, cross-component dependencies or permissions.
Stable helpers `input_boolean.<prefix>_air_<reading>`,
`input_number.<prefix>_air_<reading>_<level>`, page timers, switches, colour
helpers and Classic controls keep their manifest contracts. Continue using
existing HA sensor bindings, configured threshold sources and History and
Recorder requests. The instance owns inputs and area mappings. Cards, dashboards,
packages and assistant bindings are managed. Local files, registries, history
and overrides stay outside the release overlay.

## Compatibility and notices

Existing profiles need no edit. Keep Classic as default. Document the optional
key and removal of foreign readings in README and UPGRADE. Save the previous
profile before opting in and restore it with the previous managed version on
rollback. No stable removal is proposed. A discovered breaking change requires
the one-minor transition and upgrade notes under the compatibility policy.
No new notices, alarm rules, hint changes or assessment revisions. Localize
source selection, placement and history messages in English, Swiss German
standard usage and Polish.

## Evidence and limits

Verify the design's acceptance matrix with legacy and keyed renders, pytest,
Node, the pinned Frame HA reader, signed-in isolated staging, browser checks
and a managed rollback preserving Recorder and user files. Use the catalog
check selector including full checks for the manifest and HA configuration.
No ESPHome change. Preserve the seven-point CO₂ replay in the plan.

Verified in the baseline source: the renderer preserves groups but NG can
borrow another room's metric and the policy loop takes one entity per metric.
Open checks include ordinary-user registry visibility and reader compatibility.
Treat absent metadata conservatively. Require separate review for any additional
permission or wire change. Native clients, installation, migrations, more PM
fractions and model hosting are outside M1.
