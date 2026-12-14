# weather: upgrade notes

## 0.5.0 (2026-12-11): a red weather warning interrupts

The kind `weather.warning` moves to `revision` 2 and its attention ceiling to `interrupt`.
`sensor.weather_notices` raises it at attention `interrupt` while the most severe warning's level is
`red`, and at `glance` for any other level. `weather.wind` is unchanged (`glance`, revision 1).

The classic Ramka shows an `interrupt` notice as a banner from ramka 0.42.0; Ramka NG shows it as a
pill. A surface that wakes for `interrupt` can now light a dark screen for a red warning: the classic
Ramka does so with ramka 0.42.0 and notices 0.2.0. Quiet hours limit it (off by default), and so does
lowering the kind with `script.domosenso_notice_set_policy` (`kind: weather.warning`, `attention:
glance`), which switches it off. The hub's daily cap `interrupts_per_day` does not: it counts
`presented` receipts, and the Ramka sends none for its banners. After the warning ends, the 15-minute
hold keeps the notice at attention `glance`.

### What a home does

- `update`, `render` and deploy. Nothing else changes.

## 0.4.0 (2026-12-11): weather warnings and strong wind as home notices

weather raises its first home notices (SPEC-076, SPEC-078). It declares two kinds in `notices.yaml`
(stability `experimental`), with their `notice.warning.*` and `notice.wind.*` texts in English,
German and Polish. The package gains `sensor.weather_notices`, the producer the notices hub reads:

- `weather.warning`, with the `warnings` input, while `sensor.weather_warnings` is above 0. Its text
  (`event`, `level`), `because` (`yellow`, `orange` or `red`) and `time.expires` (while still ahead)
  come from the most severe warning; severity `critical` for a red warning, otherwise `warning`.
- `weather.wind` while `sensor.weather_wind_level` is `strong` or `gale`, severity `warning`, with
  `because: [strong]` or `[gale]` and the judged speed (km/h) as its `wind` fact.

Both are at attention `glance` and open the Ramka's Climate page on its `warnings` sheet. As
`binary_sensor.weather_warning`, a notice stays 15 minutes after its cause ends. A rise in level
(`yellow` to `orange` to `red`, `strong` to `gale`) starts a new `since`, so a notice dismissed at the
hub comes back at the higher level; a fall keeps `since` (the sensor's attribute `levels`). The sensor is always
rendered (without the `warnings` input it judges the wind only) and is excluded from the Recorder.
The manifest names the wind level sensor's quantity (`wind`, its `judged` attribute). The wind level,
`binary_sensor.weather_warning` and `sensor.weather_warnings` render as before. The rules are in the
new `README.md`.

### What a home does

- `update`, `render` and deploy. Without the `notices` component nothing reads the new sensor.

## 0.3.0 (2026-11-21): the wind status and official weather warnings

Adds a package, `packages/weather.yaml`, and a script, `shell/weather_warnings.py`:

- the wind thresholds as helpers (`input_number.weather_wind_{breezy,strong,gale}`, seeded once
  from `wind_breezy`, `wind_strong`, `wind_gale`: 29, 39, 62 km/h) and `sensor.weather_wind_level`
  (calm, breezy, strong, gale);
- with `warnings:`, `sensor.weather_warnings`: every official warning of level yellow and up in
  effect for the region, from the MeteoAlarm feed, most severe first;
- `binary_sensor.weather_warning`: dangerous weather, the wind level strong or gale or any warning.

Additive: the weather entity and the assistant bindings are unchanged.

### What a home does

- Nothing, for the wind level from the weather entity's speed.
- Gusts (optional): `gusts: open_meteo` in the inputs. The package's rest sensor sends the home's
  coordinates, rounded to two decimals, to api.open-meteo.com every 15 minutes.
- Official warnings (optional): `warnings: {country: <feed>, region: <area>, language: en}`. The
  country is the MeteoAlarm feed's name (`switzerland`, `germany` ...), the region the area as the
  feed spells it (a MeteoSwiss warning region, for example) or its EMMA_ID code, the language the
  text's (`en` by default; Switzerland's feed also has `de`, `fr`, `it`). A home that set up Home
  Assistant's `meteoalarm` binary sensor for an earlier prototype can remove it: it keeps one
  warning only.
- Update weather before the Ramka and Pocket: they show the status only when these entities exist.

## 0.2.0 (2026-11-02): component-backed assistant answers

Adds the optional version 1 assistant definition and private source bindings (SPEC-029).
Existing entities, helper values, dashboard preferences and automation actions are preserved.
The component's metadata alone does not grant the Frame app access to its data.

### What a home does

Upgrade DomoSenso tooling to a revision supporting assistant metadata **before** updating this
component; old tooling cannot install its bindings template correctly. After this version is
released, run `domosenso update weather --to 0.2.0` and review the normal staging/deployment plan.
Deploy the generated `domosenso/assistant/weather.yaml` alongside the matching inventory.
With a compatible Frame bridge, reload metadata, choose the frame in **Assistant sources**,
review the proposed sources and save the selection. Existing supported answers do not require
another APK just to change labels or thresholds. New answer types require a compatible app.

No automatic exposure or control is added. Missing metadata, permissions, fresh observations or
assessment rules produce qualified/unavailable answers. Keep old tooling and component versions
together when reverting. See [shared setup and limitations](../../docs/ASSISTANT.md).

