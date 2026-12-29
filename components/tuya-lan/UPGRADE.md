# Local Tuya climate reports

## 0.1.0

First optional release. No change to existing home inputs is required.
Keep a backup, the old credentials and a copy of the previous room bindings.
A new entity has its own Recorder series. Previous measurements remain under
their old IDs until the installation's history retention limit.

To roll back, re-enable the previous provider and confirm fresh measurements.
Restore the old room and outside bindings, render the consuming components,
then remove the local receiver configuration, restart and verify the dashboard.
Remove only files and secrets dedicated to this receiver.
