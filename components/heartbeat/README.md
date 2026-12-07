# heartbeat: field notes

A satellite Home Assistant (a wall tablet that runs its own, a second building) publishes a
heartbeat to MQTT; the main Home Assistant watches it and alerts through core `alert`. SPEC-070.

## Getting the topic to the main broker

When both Home Assistants use the same broker, nothing else is needed. A satellite with its own
broker forwards the topic with one bridge rule. In Mosquitto, in the satellite's bridge
`connection` block (fictional names):

```text
topic heartbeat out 1 home/satellites/dining-tablet/ home/satellites/dining-tablet/
```

Mosquitto reads bridge rules only when it starts: restart the broker after the change. A bridge
with `bridge_outgoing_retain false` strips the retain flag; the watcher does not depend on it.

## What the heartbeat says

`{ts, ha_version, ha_started, uptime_s, mem_available_mb, mem_total_mb, components, problems, ok}`

- `uptime_s`, `mem_*` come from `/proc/uptime` and `/proc/meminfo` (`publish.system`, default
  true). In a container they describe the host; inside the Android HA server's Linux guest they
  are expected to describe the device (to be confirmed per device). An unreadable file gives
  `null`, not a failure.
- `components`: `{id: version}` from `sensor.domosenso_components`, so a Ramka update shows up in
  the main Home Assistant.
- `problems`: the `publish.checks` binary sensors that are `on`, such as the Ramka's
  `binary_sensor.<prefix>_screen_client_problem` (the screen cannot wake).

## The watcher

- Silence: `sensor.heartbeat_<name>` goes `unavailable` after `stale_after_s`; a message older
  than that counts as silence too. The problem sensor turns on after `alert_after_min`.
- `alert.heartbeat_<name>` repeats after `repeat` minutes until the problem clears or someone
  acknowledges it (turn the alert off in Home Assistant), and says so once it is healthy again.
- `max_uptime_days`: `binary_sensor.heartbeat_<name>_uptime_long` turns on when the satellite's
  host has run that long. Android tablets have no unattended reboot an app may trigger; reboot by
  hand or with the vendor's scheduled power off/on, where the tablet has one.
