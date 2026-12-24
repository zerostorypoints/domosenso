# media-knob: upgrade notes

Newest first. Each entry says what changed and what a home that already runs the component has to do.

## 0.1.0 (2026-12-17): new

A Bluetooth LE volume knob on a `bermuda-presence` BLE proxy (SPEC-097). Nothing to upgrade.

### What a home does

Follow the install steps in the [README](README.md): add the knob's package and `knob_mac` to the
proxy's device file, add the knob to `domosenso/media-knob.inputs.yaml`, `domosenso add`, flash the
proxy over the air and wake the knob.
