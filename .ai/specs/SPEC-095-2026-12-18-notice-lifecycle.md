# SPEC-095 · Routine notice lifecycle

Approved 2026-12-18 in the owner's implementation plan. Extends SPEC-094.

## Goal and placement
Each home uses HA to distinguish inspecting a condition, hiding it and resolving it.
Recorder retains send attempts. Reuse HA templates, automations and optional Companion
notifications. No new integration, app, hardware, permission or shared service.

## Managed contract
Add a guarded condition response `seen` and optional `hub.seen_at`. Only an explicit
inspection can clear routine attention. Keep the condition in the centre. Restore,
snooze expiry, a new episode, realert or escalation must not inherit that inspection.
Older clients may still show the indicator. Keep hide, history and expiry compatible.
Retain the ten existing kinds. The experimental plants.dry condition can describe
recovery within a band without changing its subject, actions or attention.

Plants accepts optional dry_recovery_delta (integer percentage points, default 0)
and water_notification_tag (unique per installation and destination, absent by default).
For example use 3 and garden-water. Use the existing moisture threshold for activation
and minimum plus delta for recovery. A configured mobile digest respects Hub responses,
coalesces simultaneous crossings, keeps a bounded daily record in a restored HA
template sensor and requests removal of outdated cards. The device may ignore removal.
A local swipe never confirms watering. No general interception of notifications.
Existing installations keep their schedule and non-mobile actions. Upgrade the three
components together before opting in. Instance inputs own targets, tags and thresholds.

## Verification
Two isolated HA Core 2026.12.2 profiles, ordinary users, fake sends, both dashboards,
multiple subjects, recovery, concurrent actions, restart, stale receipt and urgent cases.
Actual mobile replacement and clearing require separate physical acceptance.
