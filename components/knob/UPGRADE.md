# knob: upgrade notes

Newest first. Each entry says what changed and what a home that already runs the component has to do.

## 0.1.0: first release

Integration and firmware pair by protocol version, not by release number:

| firmware (this component) | protocol | domosenso_knob |
|---|---|---|
| 0.1.0 | v1 | 0.1.0 |

A mismatch shows "update the integration" on the knob. Install `domosenso_knob` from
https://github.com/docere-priv/domosenso-knob (HACS or `custom_components/`), then flash the knob.
