# Upgrade notes

## 0.2.0

The optional household aggregate includes a roster and rolling 60-minute and 24-hour counts of
BLE-attributed minutes. The prior sensor fields, YAML and checkpoint remain compatible. Update the
bundled integration and restart Home Assistant. A separate Floorplan HA must also mirror the
`household` attribute. Configure optional colours and members without a BLE source in the home.

## 0.1.0

First optional BLE reception recorder. Install the bundled custom integration manually and add the
private watch and receiver mappings. See the [setup and migration instructions](README.md).

The latest completed minute is published separately for the Floorplan "Most receptions" mode.
Existing checkpoints remain readable. Replace the integration files and restart Home Assistant.
