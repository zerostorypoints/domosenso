# lights: upgrade notes

Newest first. Each entry says what changed and what a home that already runs the component has to do.

## 0.6.0 (2026-12-12): room lights define colour temperature in kelvin; needs Home Assistant 2026.12

The room lights (`light.room_<id>`) are rendered with `temperature_kelvin`, `min_kelvin` and
`max_kelvin` instead of `temperature`, `max_mireds` and `min_mireds`. Home Assistant 2026.12
deprecates the mired options, raises a repair per room light ("Template light entity uses deprecated
options in mireds") and stops accepting them in 2027.6.0. Entity ids, inputs and commands are
unchanged. The reported values are now the group's own: the detour over mireds had rounded them by a
few kelvin.

**Minimum Home Assistant: 2026.12.0**, the first release with these options
([home-assistant/core#193273](https://github.com/home-assistant/core/pull/193273)). On an older one
(checked: 2026.11.3) every `light.room_<id>` is missing after the start, the rest of the package
loads, and the log says `'temperature_kelvin' is an invalid option for 'template'`.

### What a home does

- **On Home Assistant 2026.12 or newer:** `domosenso update lights`, then stage and deploy as usual.
  After the template entities reload the repairs are gone.
- **On an older Home Assistant: stay on lights 0.5.1.** A `domosenso` command from 2026-12-13 on
  (SPEC-081) stops this: `update` prints `requires-ha lights 2026.12`, `deploy --plan` adds the target's version, and
  `deploy --apply` ends `FAIL Home Assistant too old: lights` before it copies anything. An older
  command does not read `ha_min` and deploys the lights without the room lights, so update the command
  first. Leave lights out of the update, or name the version: `domosenso update lights --to 0.5.1`.
  Update Home Assistant first, then lights. 0.5.1 keeps working on 2026.12, with the repairs, until
  2027.6.0.
- **Going back** to a Home Assistant older than 2026.12: return to lights 0.5.1 first.

## 0.5.1 (2026-11-21): lit readings stay out of the ambient median

The presence room's ambient sensor takes a reading only once it is 10 s old and no bulb of the group
has switched meanwhile: a sensor in the room sees the lamp a few seconds before the bulbs report on,
and those readings had reached the median (SPEC-053, implementation notes 0.5.1). The sensor gains a
`pending` attribute; entity ids are unchanged.

### What a home does

Nothing: `update lights` renders it. Without `presence_rooms` the package is the same as in 0.5.0.

## 0.5.0 (2026-11-20): rooms whose light follows presence

Adds the optional input `presence_rooms` (SPEC-053): per room an automation that switches the Hue
group on at entry in the dark and off after `off_after` without presence, a hold helper, an ambient
and a median illuminance sensor, a last-distance sensor and an automation for restarts. Assistant
and assistant-action metadata are unchanged.

### What a home does

Nothing: without `presence_rooms` the package renders as in 0.4.0. To use it, remove any local
automation on the same group, add the room to the inputs, render and stage. Run it on one Home
Assistant per Hue group.


## 0.4.0 (2026-11-04): optional assistant action metadata

Adds a private managed `domosenso/assistant-actions/lights.yaml` sidecar for explicit light on/off.
This is descriptive metadata: no service is called and no write grant is enabled.
Existing inputs, HA entities, automations, read definitions and default behaviour are preserved.

### What a home does

After release, upgrade tooling to support SPEC-033 before running
`domosenso update lights --to 0.4.0`; review and deploy the matching inventory and
private sidecars through normal staging. Use a bridge advertising these actions at revision 1
and a client supporting control protocol version 1; released minimum versions are pending.
Review exact targets and explicitly enable/grant controls in the existing integration editor.
Read exposure alone never grants control. Template-light commands continue to use the existing Hue group indirection.
The action-only optional `group: {entity}` relation records the actual `rooms[].group`
for a proxy while preserving its read identity and command target. The bridge must review
current members, bind grants/revisions to that membership and invalidate scope growth;
unknown membership blocks control. No group or room is guessed and no input is added.

For downgrade, update to the preceding component tag and deploy sidecar removal before
reverting tooling. Retain the compatible bridge/client until the change is verified; never
migrate grants to changed bindings. Legacy schema-1 reads and timers remain supported for at
least one minor version. See [protocol and limits](../../docs/ASSISTANT.md).

## 0.3.0 (2026-11-02): component-backed assistant answers

Adds the optional version 1 assistant definition and private source bindings (SPEC-029).
Existing entities, helper values, dashboard preferences and automation actions are preserved.
The component's metadata alone does not grant the Frame app access to its data.

### What a home does

Upgrade DomoSenso tooling to a revision supporting assistant metadata **before** updating this
component; old tooling cannot install its bindings template correctly. After this version is
released, run `domosenso update lights --to 0.3.0` and review the normal staging/deployment plan.
Deploy the generated `domosenso/assistant/lights.yaml` alongside the matching inventory.
With a compatible Frame bridge, reload metadata, choose the frame in **Assistant sources**,
review the proposed sources and save the selection. Existing supported answers do not require
another APK just to change labels or thresholds. New answer types require a compatible app.

No automatic exposure or control is added. Missing metadata, permissions, fresh observations or
assessment rules produce qualified/unavailable answers. Keep old tooling and component versions
together when reverting. See [shared setup and limitations](../../docs/ASSISTANT.md).

## 0.2.0 (2026-10-21): a package with room lights that follow the bulbs

New artifact `templates/package.yaml.j2` → `packages/lights.yaml`; new optional inputs `rooms` and
`battery_sensors`; new entities (`provides` in `component.yaml`). Nothing that existed changes.

### What a home does

- Nothing, unless it wants the package: then `domosenso add lights@0.2.0` (or `update`), list its
  Hue room groups in `rooms` (with `id` where the current `unique_id` is not `room_<group object id>`),
  and remove its own template lights and sensors with the same `unique_id`s: Home Assistant refuses a
  second entity with a given `unique_id`.
