# SPEC-060 — BLE reception recorder

Status: approved 2026-12-03

Source: a household requested automatically generated watch reception maps after a passive BLE
observation showed that a central advertisement feed does not provide a scan history per receiver.

## Goal and placement

A Home Assistant installation can record reception of selected watches at its existing Bermuda BLE
receivers and publish a rolling observation for Floorplan. HA supplies the scan infrastructure;
Bermuda identifies configured devices and exposes a short history for each receiver. Neither
stores that per-receiver history over a day as a bounded aggregate. The recorder is a reusable
optional Home Assistant custom integration, and the home's watch mapping stays in its own config.

## Options

1. Store the generic Home Assistant advertisement feed. It is already available, but it coalesces
   repeated payloads and chooses a source across scanners. Its counts cannot provide comparable
   reception histories for the receivers.
2. Use Bermuda's existing per-receiver history and add a durable collector in HA. This uses the
   watch identities the installation already manages and gives the collector the same monotonic
   clock as Bermuda. This is the proposed first implementation.
3. Change ESPHome firmware to stream every frame. That could measure a GPS watch's actual broadcast
   interval with a controlled single-receiver test. It adds firmware and traffic and is outside the
   initial recorder.

## Devices and integration

- Required: Home Assistant with Bermuda and at least one working, area-assigned BLE receiver.
  Bermuda's existing device enrollment remains the source of identity. Garmin watches are the pilot
  devices. Device availability and recognition depend on the watch's radio mode and enrollment.
- A read-only probe against the pilot installation verified that Bermuda's `dump_devices` service
  returns bounded `hist_stamp` and `hist_rssi` arrays and receiver area IDs for selected devices.
  Pin and test the first supported Bermuda release or build before claiming compatibility.
- Run the custom integration on the NAS that has the receiver network. The Ramka reads published
  aggregates from the HA instance it displays. Sharing an aggregate to a separate local TCL Home
  Assistant is a separate transport concern. It requires an explicit instance configuration.

## Inputs and collection

- Configure a short explicit list of Bermuda device selectors with a display label and optional
  `provisional` flag. Fictional labels: Alex and Sam. Resolve selectors against the installed
  Bermuda adapter, including supported resolved private devices. Keep selectors local. Never
  copy IRKs or put device MACs into the sensor or event logs.
- Poll only those devices, every 10 seconds initially. Adapt the documented dump response at a
  single boundary. Validate the histories and require timestamps from receivers that supply them.
- A fresh observation is a watch, receiver and monotonic sample timestamp. Re-read overlap on
  each poll; one observation is counted once. On cold start, ignore samples already outside
  the current collection window. Resume from persisted aggregates after HA restarts, checking
  the clock epoch and refusing to turn a cached history into new observations. Avoid double
  counting when a private identity and a direct address refer to the same physical watch.
- Store time-binned aggregates for 14 days by default in local HA storage, with timed pruning.
  Publish in one-minute batches. Store per watch and room the reception sample count and the
  number of distinct minutes in which a sample was received. Keep a coverage signal for missing
  polling intervals and missing receivers. A capped or unparseable Bermuda history is visible
  as incomplete coverage, not as zero reception. Do not retain raw advertisements.
- Favour one minute of observed reception for each watch and area in comparisons. High repetition
  alone cannot inflate this measure indefinitely. Several nearby receivers can observe the same
  watch in a minute. The recorder does not estimate time spent in a room or drive person or light
  entities.

## Output, ownership and compatibility

- Provide `sensor.floorplan_ble_reception` for Floorplan. Preserve the completed-observation
  attributes `window_start`, `window_end`, `receivers`, and `devices`. For the existing card,
  `devices[].counts` remains a count of observed samples. An additive field for distinct minutes
  can be exposed once the card can label the two measures separately.
- Only aggregate records and their collection coverage leave the collector. Read-only dashboards
  can render labels and counts; the collection source and storage stay inside HA. The first
  view is the rolling 24 hours. The history is for diagnostics, independent of HA's recorder
  retention, and should not create one HA state per incoming observation.
- The Floorplan document, Ramka swipe, Bermuda configuration and all existing person trackers
  keep their current contracts. Homes without the sensor see their current Floorplan.
  Where a static template sensor is already installed, document how to replace its provider
  with the integration without leaving a duplicate. Keep an opt-in configuration and document
  installation, reload or restart, rollback and deleting the collector's own local storage.
- Reusable implementation and fictional tests belong in the shared framework. Installation
  selectors, labels and reports belong in the private instance. Record the integration and new
  feature in the manifest and upgrade notes before release.

## Verification

- Synthetic histories cover duplicate polls, expiry, restart and clock reset, simultaneous
  receivers, capped history, missing data, multiple sources in one area, and the separate counts
  for zero receptions and no receiver. Wrong or unavailable devices stay visible as unavailable.
- An independent fresh home must load the sensor without storing addresses in its published state.
  Restart HA and verify that old samples are neither lost nor counted twice. Verify Floorplan
  touch controls and compare the generic HA feed and the Bermuda receiver history side by side.
- On the pilot installation, compare a stationary enrolled watch near a known receiver and a
  move between adjacent rooms. Repeat for connected and disconnected phone Bluetooth. This
  tests observability and leakage rather than promising room-level presence accuracy.
