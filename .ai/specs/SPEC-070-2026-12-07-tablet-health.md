# SPEC-070: wall tablet health — the Ramka's screen client check

Status: approved 2026-12-07 (maintainer, in the drafting session)
Source: a maintainer's standalone wall tablet ran 31 days without a reboot; memory ran out, the
Companion app's local push channel died, and every later `script.<prefix>_screen_on` failed with
"not connected to local push notifications" while the radar kept reporting presence. The screen
stayed dark for hours and nobody was told. Recovery needed ADB.

## Goal

A home learns within minutes that a wall tablet can no longer wake its screen, and the tablet
recovers on its own wherever the Companion app comes back. (A standalone tablet's heartbeat to
the main Home Assistant: Part B, outside the catalog.)

Placement test:

1. Home Assistant has the parts, not the surface: `mobile_app` raises on a lost push channel but
   exposes no entity for it; a trigger-based template entity and the existing `alert_notify`
   compose the rest.
2. A second home needs it: any home with a Ramka driven by the Companion app.
3. Intervals and the alert's recipient stay in each home's inputs.

Checked and not used: Companion `sensor.<slug>_last_update` staleness alone (sensors keep
arriving over the webhook while the push socket is down, so it does not see this failure;
inference from the incident: the NAS-side sensors were stale, the local ones were not checked);
Uptime Kuma / Healthchecks.io (an extra service or a cloud dependency; MQTT is already there);
HACS "Watchman" (checks entity references, not liveness). NAS polling the tablet's REST API:
the tablet's HA is not reachable from the LAN (verified 2026-12-07: port 8123 refused on the
tablet's address; access goes through ADB forwarding), so the tablet pushes.

## Part A — ramka 0.37.0: screen client check

The Companion app is the screen client: every wake, sleep and brightness change goes through
`notify.mobile_app_*`. When its push channel is gone those calls raise.

- `script.<p>_screen_on` becomes a guard around a new `script.<p>_screen_send` (today's
  sequence, unchanged). The guard runs the send under `continue_on_error`, fires
  `<p>_screen_client` `{ok, source: screen_on}` and, when the send raised, ends its own run with
  an error. Callers get `sent: true` only from a delivered send; the startup retry in
  `<p>_reconcile_after_start` waits for it as before. Amendment at implementation: a called
  script's error stop does not stop its caller in HA 2026.9 (checked), so a failed wake no longer
  aborts the calling automation; the near automation then shows the controls on a dark screen,
  which wakes when the client is back.
- `automation.<p>_screen_client_probe`: every `screen_client.probe_minutes` (default 5) and two
  minutes after a start, send `command_update_sensors` (harmless; it also refreshes the
  Companion's sensors) the same guarded way and fire the same event with `source: probe`.
- `binary_sensor.<p>_screen_client_problem` (device_class `problem`, trigger-based template on
  that event): `on` after a failed send, `off` after a successful one. Attributes `last_ok`,
  `last_failure`, `source`, `failures` (in a row), `component: ramka`.
- Recovery, `automation.<p>_screen_client_recover`: while the problem is on, probe every 30 s
  for `screen_client.retry_minutes` (default 10), then fall back to the regular probe. When the
  problem turns off and the frame is not `off` (presence woke it while the client was gone),
  run `script.<p>_screen_on`, so a screen that stayed dark lights up as soon as the Companion
  reconnects.
- With `alert_notify` set: `automation.<p>_screen_client_failed` alerts after
  `screen_client.alert_minutes` (default 15) of problem and once on recovery.
- On the wall (amendment of 2026-12-07, the maintainer's choice of a first channel): the clock
  card takes `health: binary_sensor.<p>_screen_client_problem`; while it is on, the condition line
  says the screen cannot wake, in the error colour, ahead of a weather warning; the line below
  starts with since when.
  Both clock cards of the Ramka dashboard get it. Translations `card.clock.screen_client{,_since}`.
  It works without a second Home Assistant; a dark screen shows it once someone touches it.
- What HA cannot do: restart the Companion app or Android. That stays with the device side
  (HA Server supervision, Frame), tracked outside this spec.

New input (optional): `screen_client: {probe_minutes: int=5, retry_minutes: int=10,
alert_minutes: int=15}`.

## Part B — heartbeat to the main Home Assistant: not in the catalog

Amendment of 2026-12-07, after review by the maintainer: the drafted `heartbeat` component is
withdrawn. A heartbeat published from inside Home Assistant stops when Home Assistant stops, and
its device readings (`/proc` inside the Android server's guest) are unverified. Only a standalone
wall tablet (the Android HA server with Frame) needs it, so it belongs to the Android HA server:
the app supervises Home Assistant, knows the device's memory and uptime, and publishes the
heartbeat itself to its local broker with MQTT discovery, so the main Home Assistant creates the
entities with no component. Device loss is covered by the client's last will and the bridge's
remote notification. The alert on those entities is the home's local layer.
`binary_sensor.<p>_screen_client_problem` (Part A) is the one Home Assistant fact that heartbeat
reports; the server reads it from its local Home Assistant.

## Part C — nightly maintenance reboot

Not built. No ADB-free mechanism exists: Android lets only a device-owner or system app reboot,
the Companion app has no reboot command, and provisioning a device owner needs a factory reset or
ADB on a device without accounts. Some vendors ship a scheduled power off/on in Settings; whether
a given tablet has it is checked on the device, and it is the home's setting, not a component's.
`max_uptime_days` in Part B shows when a reboot is due.

## Artifacts and layers

ramka: `templates/package.yaml.j2` (managed), manifest inputs and provides, README (field notes:
what the probe sends), UPGRADE.md 0.37.0. Thresholds and the alert's recipient stay in the home.

## Compatibility

Part A adds entities and one internal script; `script.<p>_screen_on` keeps its name and
response. No home must change anything; the alert appears only with `alert_notify`.  No STABLE CLI surface changes.

## Tests

- pytest render tests: ramka with and without `alert_notify` / `screen_client`; input limits.
- `catalog_check --strict`, `ha-check ramka`.
- Runtime, HA 2026.9.2: a `mobile_app` registration without a push channel turns the problem on;
  a delivered send turns it off.
- Device acceptance, in the home: kill the Companion app on the tablet; the problem turns on
  within the probe interval and the screen lights up once the app is back with presence on.

## Out of scope

Restarting the Companion app, Android or the HA server from HA; Frame's own memory use; the
heartbeat (Part B, the Android HA server).

## Open questions

- `command_update_sensors` raises on a lost push channel the same way as the screen commands:
  inference from `mobile_app`'s notify path (one code path for every message); verified on the
  device during acceptance.
