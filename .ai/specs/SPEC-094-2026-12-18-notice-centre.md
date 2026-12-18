# SPEC-094 · Routine reminders and send evidence

Status: approved 2026-12-18 (owner's review of the centre design and implementation plan).
Extends SPEC-077, SPEC-078 and SPEC-083.

SPEC-095 extends this baseline with routine inspection and optional watering summaries.

## Goal

Home Assistant runs automations, sends messages and records history. A wall display
needs one way to clear a routine condition across screens connected to that HA and
check recent sends. This belongs in the reusable Notices, Plants and Ramka components.
Each installation has its own state. No device, external service or new integration
is required. Test on HA Core 2026.12.2 with existing template, script and Recorder.

## Contract and ownership

- Managed Notices package. Add hide for conditions, without changing dismiss, strikes,
  kind policy or the producer. Extend script.domosenso_notice_respond with optional
  expected_since and expected_hidden_at. Compare the id, occurrence, revision and
  episode before a change. Restore can only undo the hidden state it targeted.
  End a routine hide on a new episode, realert or escalation. Keep the existing
  15-minute default. No new kind or change to a kind's revision.
- Managed Plants package. Emit domosenso_notice_send before and after existing
  notification actions. Only a generated attempt id, code, time, channel, count
  and stage may enter the public record. No message, destination or user.
- Managed Notices sensor.domosenso_notice_send (additive-only) holds the last
  safe stage and start of coverage. HA Recorder keeps state history according to
  local policy. Optional on the dashboard, no new required inputs. A completed
  action does not prove delivery. No retrospective reconstruction.
- Managed Ramka cards and dashboard. Read the above sensor on demand for up to
  50 attempts over seven days. Keep the bell available. A routine pill opens the
  centre directly. Classic shares response rules. Retain source-only legacy rows.
  Keep urgent attention distinct. Never substitute dismiss for hide.
- The CLI must refuse an incomplete index when locked notice sources are missing.
  Restore ignored outputs with a full render before a partial change.

## Compatibility and checks

Existing mobile targets and schedules are instance inputs. No Android or policy
migration. Older hubs advertise no hide support. Existing callers retain their
original response vocabulary. Upgrade all three components together to enable the
complete centre. No global notify listener, technical commands or cross-home sync.

Run schema, CLI and template regressions, card tests, HA package checks and
isolated browser scenarios with ordinary users, synthetic sends, restart,
recurrence, rejection, two plants, stale restore, alarm, no history and Classic.
Verify the original controls and timer overlays. Physical wake and audio are separate.
