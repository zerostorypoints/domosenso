# watchdog: upgrade notes

## 0.1.0 (2026-12-11): first version

A new component: `packages/watchdog.yaml` with `sensor.watchdog_notices`, the producer of
`watchdog.silent`, `watchdog.unavailable`, `watchdog.battery_low` and `watchdog.watched` (all
experimental, revision 1). Needs the notices hub (component `notices`) to show anything.

### What a home does

- Before installing, read "What it judges" in the README and set `ignore` (phones and tablets:
  `{integration: mobile_app}`) and `silent.rules` for sensors that report rarely.
- To watch a health signal (a BLE scanner, a backup state), list it in `watch`. SPEC-075's
  `health.problems` was never released; its items are written the same way here.
- After the first day, look at the notices and tune the inputs.
