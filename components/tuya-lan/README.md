# Local Tuya climate reports

This opt-in receiver connects directly to configured sleeping Wi-Fi thermohygrometers.
It needs no Tuya login during operation. The device firmware may still contact a
cloud service. Test each sensor on a network with working local Wi-Fi and without
Internet access before claiming independent operation.

## Fit

Use devices that accept authenticated Tuya 3.4 LAN sessions and send a complete
report on connection. The expected datapoints are 1 (tenths of a degree Celsius)
and 2 (relative humidity in percent). Confirm both on the specific firmware.
Reserve private IPv4 addresses for the sensors. The receiver neither discovers
devices nor sends setting changes. It makes repeated connection attempts, which
cost network traffic and can affect battery life. Test against an independent
reference before using it for control or alerts.

## Install

1. Obtain the device ID and local key for each sensor through the owner's
   authorized device account. Keep them private. Re-pairing may rotate the key.
2. Copy the complete `custom_components/domosenso_tuya_lan` folder into
   `config/custom_components/` on the HA host. The catalog renderer does not copy
   custom integrations. HA normally installs the pinned TinyTuya requirement.
   On a host that skips package installation, stage the unmodified `tinytuya`
   package from the matching distribution under `domosenso_tuya_lan/_vendor/`
   with an empty `_vendor/__init__.py` and the distribution licence. Verify its
   Python dependencies in the target HA runtime. For this offline copy only,
   set the staged manifest's `requirements` to `[]` after confirming the bundled
   version. Otherwise configuration checks may attempt to install it. Keep
   the source manifest unchanged. Never copy cached bytecode.
3. Put the device ID and key in the installation's private HA secrets file.
   Use a unique slug for each physical device. Add the following to
   `configuration.yaml`, substituting your own secret references.

```yaml
domosenso_tuya_lan:
  expire_minutes: 90
  devices:
    study:
      host: !secret study_sensor_address
      device_id: !secret study_sensor_id
      local_key: !secret study_sensor_key
```

4. Validate HA configuration, back up and restart. Check
   `sensor.tuya_lan_study_temperature` and `sensor.tuya_lan_study_humidity`.
   They remain unavailable until the first complete, valid sample. The UTC
   `last_sample` attribute advances even when both numbers stay constant.
   After the configured lifetime without another report, both are unavailable.
   The receiver supports one to eight sensors and lifetimes of 1–360 minutes.
5. Check natural wakes, rapid changes, missed samples and restart behaviour.
   Keep the old source active during comparison. Allow the new IDs in Recorder
   if the installation uses an allowlist. Once verified, reference the pair
   from the room's shared `climate` or the home's `outside` input. Render
   climate-air and Ramka with the same home inputs. Check dashboards, history
   and area assignments. Disable any former account integration only after
   checking every device that shares it.

## Operation

One bounded receive task serves each pair. A failed attempt waits at least
0.6 seconds before retrying. The connection closes after every attempt. A valid
report starts a 30-second quiet period. No missing value is filled from another
source. A sensor can sleep through an attempt or disconnect before a report
arrives. Longer expiry keeps an old reading visible longer without improving
reception. Inspect the sample timestamp and avoid verbose transport logging.
