# knob: upgrade notes

Newest first. Each entry says what changed and what a home that already runs the component has to do.
Each entry carries the integration and firmware pairing of its version.

## 0.1.0: first release

The first release: the prototype and step 2 together (SPEC-058). The menu (hold anywhere) and its
modes Rooms, Climate & air, Media and Lights; the input and scene wheels; quick actions; the room
summary on the carousel; the settings dashboard `knob-settings.<lang>.yaml` with
`custom:knob-settings-card`; the integration's per-room store and the radar link;
`sensor.knob_home_rooms` from the home inputs; three display states (active, dimmed, off after
`number.<knob>_off_after`, default 60 s, 0 = never; SPEC-058 amendment 17); Wi-Fi off after
`number.<knob>_wi_fi_off_after` minutes without input (default 60), controls blocked while not
connected, and Bluetooth disabled (amendment 18).

A new home follows the README's "Install". A home that ran a development render of the knob before
the tag:

1. `domosenso update knob --to 0.1.0` (or `render knob` from the tag), then deploy: the dashboards,
   the card and the package come from the tag.
2. Install `domosenso_knob` 0.1.0 from HACS in place of a copied development version, and restart.
   A store from the prototype is migrated on the first start: `text.<knob>_quick_actions` is moved
   into the integration's store and removed. The number entities keep their values.
3. Flash the device file over the air, so the remote package is the tag's
   (`...knob.yaml@knob/0.1.0`).
4. Register the settings dashboard (README, "Register the settings dashboard") if the home has not.

### Integration and firmware pairing

The firmware (this component, flashed from the device file) and `domosenso_knob` (HACS,
https://github.com/docere-priv/domosenso-knob) pair by protocol version, not by release number. Keep
both on a pair from this table; a mismatch shows "Update the integration" on the knob.

| knob (firmware) | protocol | domosenso_knob |
|---|---|---|
| 0.1.0 | v1 | 0.1.0 |

Within protocol v1, keys are only added: an older firmware ignores what it does not know, and a
firmware without a key from the integration falls back (without `modes`, the menu offers Rooms
only).

"Allow the device to perform Home Assistant actions" is not needed; a home that turned it on may
turn it off.
