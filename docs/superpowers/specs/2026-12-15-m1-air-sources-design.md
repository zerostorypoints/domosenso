# M1 · One air source from the room to the chart

**Approved for planning · 15 December 2026.** The maintainer approved option A and this design.
See the [M1 implementation plan](../plans/2026-12-15-m1-air-sources.md).
The example below is synthetic. This design covers implementation order and acceptance.
Changing the component's public inputs requires a numbered, approved contract specification
under `.ai/specs/` before implementation. No release, migration or change in a home is implied.

## Outcome and placement

A person selecting Office → Desk → PM2.5 sees the Desk reading, opens its history and
returns from Ambient to the same source. Bedroom has CO₂ only. It cannot inherit dust,
VOC or a quality score from Office. For the same permitted source an assistant must
identify the same measurement or decline to attribute it.

Home Assistant (HA) owns areas, devices, entities, access, states, Recorder and History.
Ramka owns how an existing selection follows a person across wall views. The Frame HA
integration owns authorization and evidence for assistant answers. Multiple homes can
use these rules unchanged. The assignment of a particular sensor stays in its installation.
See [the catalog principles](../../PRINCIPLES.md), [multiple air rooms](../../../.ai/specs/SPEC-042-2026-11-07-ramka-air-rooms.md)
and [assistant source parity](../../../.ai/specs/SPEC-032-2026-11-03-assistant-source-parity.md).

## Why the current result changes with array order

At catalog `45538cc1` (ramka 0.43.0) the following paths have distinct roles.

- `components/ramka/templates/_home.jinja` preserves individual groups in `air_rooms`
  but collects the first entity per metric in `air` for shared helpers. The Ramka
  assistant template derives policies from that collection. A helper list cannot identify
  every station. The NG layout keys in `_ng.jinja` can also include list positions.
- `cards/ng/widgets/air-data.js` starts from rooms with CO₂, keeps one score and falls
  back to the first reading when a room lacks that metric. Ambient assigns unplaced
  sources to the first room. An existing unit test expects that fallback.
- `cards/ng/pages/air.js` selects by room and metric. The chart requests history for
  the resulting entity. `air-chart.js` already ignores a superseded promise. Protect
  that behavior by testing it. Fix the selection upstream of the request.
- In [Frame HA at 672b1eed](https://github.com/zerostorypoints/domosenso-frame-ha/blob/672b1eed/custom_components/domosenso_frame/assistant_data.py#L722-L789),
  the air answer includes subjects, source references and evidence. A subject ID can
  stand in for a missing room key. This is insufficient evidence of physical location.

## Approaches

**A · Selected.** Use HA identity, preserve station membership in generated configuration
and allow one optional station key where HA cannot resolve ambiguity. Test JS and Python
against the same examples. This keeps NG usable without the bridge, at the cost of an
explicit mapping for ambiguous sources.

**B · UI filter only.** Removing the foreign-room fallback would fix the simplest case
quickly. Two PM2.5 sources in one room would still compete, and the assistant could
resolve a different source. Keep the filter as the first regression fix within A.

## Proposed input and identity rules

Existing `ramka.air` mappings and lists remain valid. A single list entry represents
one declared group. For multiple groups in a room use the existing list form.
Propose `station`, an optional local string on a list entry, absent by default.
Use a stable, unique lowercase slug within a Ramka profile. Reject invalid or duplicate
explicit keys with the conflicting input paths. A key never grants access.

```yaml
air:
  - label: Window
    room: office
    station: window
    co2: sensor.office_window_co2
    pm2_5: sensor.office_window_pm
    score: sensor.office_window_score
  - label: Desk
    room: office
    station: desk
    pm2_5: sensor.office_desk_pm
    voc: sensor.office_desk_voc
  - label: Bedroom
    room: bedroom
    co2: sensor.bedroom_co2
```

The keys illustrate the exception for two groups that HA cannot distinguish.
No shared home schema change is proposed. Its existing room-level air object still
maps to one group. Explicit Ramka inputs retain their existing precedence.

1. Keep the configured entity reference for HA state and history requests. Bind
   it to a registry identity when available. Validate each channel against its
   authorized installation, device, metric and unit. Group by an explicit station
   key when present, otherwise a single verified HA device when it identifies
   exactly one station. An explicit grouping must not silently override a conflict.
2. A static YAML render has no live registry. Emit the configured group, room hint
   and exact entity references. At runtime use only registry information already
   available to that client. Without a device identity use the exact declared group
   within that profile, keyed by its sorted metric/entity pairs. That fallback is
   scoped to one configuration. Invalidate it on membership changes. Never derive
   identity from the label, position or matching numeric values. Prompt for an
   explicit key only where the existing grouping cannot be resolved reliably.
3. Use a confirmed room mapping or the HA entity area, then device area where
   applicable. Reject conflicting assignments for room-level use. A missing area
   preserves a station's own readings. An unconfirmed label alone cannot place it
   in a room. An explicit room can be confirmed independently where HA has no area.
   A room move ends the previous binding interval. Do not attribute prior history
   to the new room. A replacement sensor starts a separate series.
4. Within a room, select a permitted explicit station, otherwise the only matching
   source. For competing sources show their labels and require a choice for a single
   value. A screen remembers the choice within its own session across view changes.
   On reload use the configured preference if one is valid, otherwise resolve again.
   If the selected source becomes unavailable, preserve the gap. If hidden or access
   is revoked, clear its values and pending results. An explicitly selected source
   cannot fall back to a sibling behind the user's back.
5. Bind score, limits, unit, time and event overlays to their actual channels.
   A score belongs to its producer. Preserve separate PM2.5 series, including a
   station with no CO₂. The overview may list readings from multiple sources
   with their labels. An aggregate must never masquerade as an individual station.

### Decisions for incomplete metadata

- **Location.** An explicit `room` in the maintained input, including one inherited
  from the shared room definition, confirms the current room when HA supplies no area.
  Only a configured, verified area mapping links a logical room key to a different HA
  area ID. Use the HA entity override before the device area. If the effective HA area
  conflicts with the maintained assignment, flag the conflict and omit room claims
  until corrected. A label-derived layout slug is never such an assignment. Resolve
  the conflict in HA or the maintained input and regenerate static YAML as needed.
- **History.** Always offer authorized entity history as a source chart. Use a verified
  binding start (for example a dated assignment supplied by the installation) as the
  lower bound for room attribution. Without one, label the chart as source history and
  omit retrospective room conclusions, including after reload. Separate a known sensor
  replacement at its effective time. Where continuity is unknown, never stitch series
  together or infer a move date from the first sample returned by Recorder.
- **Grouping.** One board can expose several sensors. Distinct keys may split a device
  into disjoint groups. A key cannot put the same entity into two stations. Preserve
  legacy mixed-device input for rendering, with separate source labels and no inferred
  shared score. Split verified devices by identity. Keep unverified channels separate
  when membership cannot be proven. A conflict in a new explicit assignment blocks
  that update with an actionable diagnostic. No registry access means no inferred
  membership beyond an unambiguous configured group. A client with less evidence
  must abstain rather than contradict a verified binding.
- **Visibility.** The card's `show` setting hides a channel on that screen, including
  its overlays, score references and pending chart results. It does not change the
  assistant's authorization. An endpoint exclusion removes it from that endpoint.
  A revoked HA permission removes it from all affected consumers. Recheck access
  before responding, invalidate affected caches and never expand an existing grant.

## Delivery sequence and proof

Each step starts with a failing case or a characterization of current behavior.
Keep each step independently reviewable. One catalog change can contain steps 1–3
and the catalog side of step 4. Bridge work belongs in its own repository.

| Step | Change | Evidence needed to proceed |
|---|---|---|
| 1. Freeze the failure | Add a fictional two-room, three-station fixture with input, intended associations and expected selections. Replace the fallback expectation in `widgets/air-data.test.mjs` with positive and negative assertions. | Demonstrate the current failure for Bedroom, reversed lists and the PM-only group. Retain valid single-group tests. |
| 2. Preserve groups | Check the manifest, `_home.jinja`, `_ng.jinja` and `_ng-app.jinja`. Keep layout and attention keys separate from station identity. Render a stable grouping without altering Classic helpers or their meanings. | `tests/test_ramka_ng.py` and `tests/test_ramka_render.py` cover mapping, list, shared input, duplicate key, renamed label, missing area and reordered input. |
| 3. Resolve once in NG | Use one pure selection function in `air-data.js`. Pass its result through Air, air-readings, air-rooms, air-chart, Ambient and score text. Key pending history, chart state and caches by HA connection or session, binding, channel, range and overlay sources. Invalidate on access or binding changes. | Unit and browser tests compare source IDs, label, current value and the actual history request. Exercise 4 h and 24 h, slow replies and returning from Ambient. |
| 4. Check the assistant | Compare Ramka policy output per entity with the existing climate-air bindings. Check the bridge's authorized mappings, projection, policy selection and `air.v1` answers against the same expected source cases. | Tests in `tests/test_assistant_bindings.py` and the bridge's assistant data and projection suites prove the same permitted source or explicit abstention. Record any missing relationship before proposing a wire change. |
| 5. Prove recovery | Run the staged browser scenario against a logged-in HA with generated dashboards. Capture the chosen station, request, response and chart. Reapply the previous managed version and profile in isolation. | Preserve prior history, local files, thresholds, unrelated automations and access to Classic. Document the before/after comparison and unresolved version differences. |

### Release and review order

1. Agree the additive contract under the next free SPEC number. Run the regression
   fixture through real template output, including the legacy mapping, before coding
   the new selection rules. Keep aggregate helpers out of the per-entity lookup.
2. Review the catalog change as one unit with separate commits for fixture, render,
   selection and browser proof. Existing claims must hold with the bridge disconnected.
3. Use the same fixture revision in the bridge's own tests. Preserve existing wire
   schemas and subject IDs. A bridge discrepancy gets a separate targeted fix and
   review in Frame HA. If the bridge already passes the cases, attach the evidence
   without a runtime change. The existing reader must tolerate the candidate catalog.
4. Stage old and candidate versions in isolation. Compare permissions, active limits
   and the unmodified Classic path. Record an explicit pass, discrepancy or unresolved
   dependency per case. M1 requires a passing fixture and rollback, with no unresolved
   source ambiguity represented as a fact. The deployment decision belongs to M2.

### Bridge boundary

Share the selection rules and fixture expectations. NG does not call the assistant
to populate a tile. A UI selection is local to the screen. For the same explicitly
requested station the assistant must resolve the matching authorized channel.
An independent room question with multiple sources lists permitted choices or requests
clarification. Never infer the user's selection from another client's state.

Keep `air.v1` and existing grants. Map only verified channel identities already exposed
to the caller. Never use matching labels, generated room-like IDs or dashboard visibility
to infer authorization. Do not export HA registry data to a language model. A stale,
restored, invalid or ambiguously placed reading cannot support a current room conclusion.
Distinguish an absent reading from a missing assessment policy. A valid reading may
still be reported without a rating. If v1 loses a necessary relation, record a failing
example, return a limited answer and review a separate protocol proposal.

### Acceptance matrix

| Scenario | Required result |
|---|---|
| Select Desk after Window | Desk PM2.5 and VOC only. No Window score. Reordering cannot change the selection. |
| Switch to Bedroom during a slow Office request | Only Bedroom CO₂. No foreign dust request for the selected chart. Discard late Office data. Keep any authorized whole-home summary separate. |
| Hide Window on one screen | No hidden value, associated score, cached chart or overlay on that screen. A separate authorized assistant query still works. |
| Revoke source access | No value, cached chart, event overlay or assistant evidence for a caller who lost permission. A new entity requires its own authorization. |
| Channel missing, unavailable or history disabled | Omit an absent capability. Show an interruption for unavailable samples. Preserve the current value when only history is unavailable. |
| Same entity name on two HA servers | No shared sample, choice, cache entry or evidence between connections. |
| Exact CO₂ thresholds | Replay 799, 800, 801, 1199, 1200, 1201, 1200 ppm. Record display band, alarm and hint separately, including the return to equality. Keep the existing v1 rule versions. |
| Incomplete source metadata | Keep a labeled standalone station. Ask for confirmation before making room claims. Reject ambiguous assignments and preserve the prior profile. |

## Compatibility, checks and release

- Existing sensors and their HA integrations suffice. Test HA Container 2026.12.2
  with synthetic entities. No additional hardware, firmware, HACS dependency or APK.
  Existing installations can keep their inputs. Store the prior inputs before using
  an optional key so older renderers can use the previous version during recovery.
- Inputs and mappings are instance-owned. Generated cards, assets and assistant
  artifacts are managed. Local overrides, HA registries, Recorder and user files
  stay outside the release overlay. No new cross-component entities, services,
  notices, permissions, alarm producers or changes to existing helper contracts.
- Document the optional field and fallback changes in the component README and
  UPGRADE notes before release. If the contract review finds a breaking change,
  apply the transition period in [Compatibility](../../COMPATIBILITY.md).
  Preserve English, German and Polish UI support.
- Run targeted Node and pytest tests during implementation. Select final checks
  with `python3 tools/ci_scope.py` against a refreshed base. Keep catalog, render,
  HA configuration, demo and [screen staging](../../HOME_STAGING.md) evidence.
  A manifest change requires full checks. No firmware change is proposed.
- Website impact today is documentation only. Stage future feature copy and
  generated examples as drafts until the release tag exists. No deployment.
- M1 ends with an isolated proof and a reversible candidate. M2 verifies native
  Frame and Pilot, the tablet with no upstream server, the full installer and a
  native backup restore. Keep Classic as the default until separate migration
  checks pass. Extra particulate fractions, new alarms, an LLM runtime and a new
  data store are outside M1.

## Decisions left to implementation

The builder may choose internal types, widget layout, test file organization and
the exact cache implementation. Verify the runtime registry information available
to an ordinary user before relying on it. Use the narrowest existing adapter that
meets the matrix. Escalate a required new permission, changed alarm semantics or
a wire-format change for a separate decision.
