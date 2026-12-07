# SPEC-070: wall tablet health — screen client check (ramka) and HA heartbeat (new component)

Status: approved 2026-12-07 (Piotr, in the session that drafted it)
Source: a maintainer's standalone wall tablet ran 31 days without a reboot; memory ran out, the
Companion app's local push channel died, and every later `script.<prefix>_screen_on` failed with
"not connected to local push notifications" while the radar kept reporting presence. The screen
stayed dark for hours and nobody was told. Recovery needed ADB.

## Goal

A home learns within minutes that a wall tablet can no longer wake its screen, or that a
satellite Home Assistant (a standalone tablet running its own HA) has stopped, and the tablet
recovers on its own wherever the Companion app comes back.

Placement test:

1. Home Assistant has the parts, not the surface: `mobile_app` raises on a lost push channel but
   exposes no entity for it; core `alert` repeats and acknowledges notifications; core MQTT with
   `expire_after` marks a silent publisher unavailable; `command_line` reads `/proc`. Both
   changes compose these; nothing new is built where HA has it.
2. A second home needs it: any home with a Ramka driven by the Companion app (part A), any home
   with a second HA that must report to a main one (part B). Both go into the catalog.
3. Thresholds, notify targets, topics and the tablet's bridge rule stay in each home.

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
- What HA cannot do: restart the Companion app or Android. That stays with the device side
  (HA Server supervision, Frame), tracked outside this spec.

New input (optional): `screen_client: {probe_minutes: int=5, retry_minutes: int=10,
alert_minutes: int=15}`.

## Part B — new component `heartbeat` 0.1.0

One component, two roles a home picks by its inputs; both may be set.

**Publisher** (`publish:`), in the satellite HA:

- `automation.heartbeat_publish` every `interval_s` (default 60) and on start: `mqtt.publish`
  (retain, qos 1) to `publish.topic` a JSON document:
  `{ts, ha_version, ha_started, uptime_s, mem_available_mb, mem_total_mb, components, problems, ok}`.
  - `ha_started`: `sensor.heartbeat_ha_started`, trigger-based on the `homeassistant` start event.
  - `uptime_s`, `mem_*`: `command_line` sensors on `/proc/uptime` and `/proc/meminfo`
    (`sensor.heartbeat_host_uptime`, `sensor.heartbeat_memory_available`,
    `sensor.heartbeat_memory_total`), only with `publish.system: true` (default true). Values are
    `null` when the file is unreadable.
  - `components`: the `versions` attribute of `sensor.domosenso_components` (SPEC-023), so the
    Ramka version travels without a list.
  - `problems`: the entity ids among `publish.checks` (a list of `binary_sensor`s, typically
    `binary_sensor.<p>_screen_client_problem`) that are `on`; `ok` is `problems` empty.
- The home's MQTT broker must forward the topic to the main broker. For a Mosquitto bridge that
  is one `topic … out 1 …` line; the README shows it with fictional names.

**Watcher** (`watch:`), in the main HA, one entry per satellite:

- `sensor.heartbeat_<name>` (MQTT, `expire_after: stale_after_s`, default 300): state `ts`,
  the document as attributes. Silence makes it `unavailable`.
- `binary_sensor.heartbeat_<name>_problem` (template, device_class `problem`, `delay_on:
  alert_after_min`, default 10): on when the sensor is unavailable, `ok` is false, or
  `mem_available_mb` < `min_memory_mb` (optional). Attribute `reason`: `silent`, `problems`,
  `memory`.
- `binary_sensor.heartbeat_<name>_uptime_long` (optional `max_uptime_days`): the satellite has
  run longer than the home wants between reboots; a warning, no alert.
- `alert.heartbeat_<name>` (core `alert`): notifies `notify` (an action, `notify.<x>`; `alert`
  is given `<x>`) with `repeat` minutes (default `[30, 120, 360]`), a done message on recovery,
  acknowledgeable in HA.

Inputs:

```yaml
publish:                       # optional
  topic: string                # e.g. home/satellites/dining-tablet/heartbeat
  interval_s: int = 60
  system: bool = true
  checks: list[entity_id] = []
watch:                         # optional
  - name: slug                 # dining_tablet
    topic: string
    stale_after_s: int = 300
    alert_after_min: int = 10
    min_memory_mb: int = null
    max_uptime_days: int = null
    notify: action             # notify.mobile_app_alex_phone
    repeat: list[int] = [30, 120, 360]
```

Integrations: `mqtt` (core; a broker both HAs reach, directly or through a bridge),
`command_line` (core), `alert` (core). Host: `container`, `haos`; the Android HA server counts
as `container` here.

Provides (all `additive-only` while 0.x): the entities above; consumes
`sensor.domosenso_components` (the CLI's inventory sensor, SPEC-023, not another component) and,
optionally, `binary_sensor.<p>_screen_client_problem` from ramka (listed under `consumes`).

## Part C — nightly maintenance reboot

Not built. No ADB-free mechanism exists: Android lets only a device-owner or system app reboot,
the Companion app has no reboot command, and provisioning a device owner needs a factory reset or
ADB on a device without accounts. Some vendors ship a scheduled power off/on in Settings; whether
a given tablet has it is checked on the device, and it is the home's setting, not a component's.
`max_uptime_days` in Part B shows when a reboot is due.

## Artifacts and layers

- ramka: `templates/package.yaml.j2` (managed), manifest inputs and provides, translations for
  the new entity names, README (field notes: what the probe sends), UPGRADE.md 0.37.0.
- heartbeat: `components/heartbeat/{component.yaml, templates/package.yaml.j2, translations/,
  README.md, UPGRADE.md}`; demo inputs `examples/demo-home/inputs/heartbeat.yaml` (both roles,
  the demo's own broker, fictional names).
- The bridge line and thresholds: the home's instance and local layers.

## Compatibility

Part A adds entities and one internal script; `script.<p>_screen_on` keeps its name, response
and errors. No home must change anything; the alert appears only with `alert_notify`. Part B is
new. No STABLE CLI surface changes.

## Tests

- pytest render tests: ramka with and without `alert_notify`/`screen_client`; heartbeat with
  each role, both, neither (renders nothing); the JSON payload template against a fixture of
  states.
- `catalog_check --strict`, `ha-check ramka`, `ha-check heartbeat`.
- Staging: a notify target that raises (a `mobile_app` registration with no push channel) turns
  the problem on and the recover automation off again after the target accepts; heartbeat sensor
  goes `unavailable` after `stale_after_s` with the publisher stopped.
- Device acceptance, in the home: kill the Companion app on the tablet; the problem turns on
  within the probe interval, the main HA alerts after its delay, the screen lights up once the
  app is back with presence on.

## Out of scope

Restarting the Companion app, Android or the HA server from HA; Frame's own memory use; the
tablet watching the main HA (the same component, swapped roles, is possible later).

## Open questions

- `/proc/meminfo` and `/proc/uptime` inside the Android HA server's Linux guest: inference that
  they show the device's values; verified only on the device. Unreadable → `null`, not a failure.
- `command_update_sensors` raises on a lost push channel the same way as the screen commands:
  inference from `mobile_app`'s notify path (one code path for every message); verified on the
  device during acceptance.
