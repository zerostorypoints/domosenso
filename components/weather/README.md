# weather: field notes

What a home needs to know beyond `component.yaml`. The wind status and the official warnings are
described in `UPGRADE.md` (0.3.0).

## Notices (0.4.0)

weather raises two kinds of home notice (SPEC-076, SPEC-078), declared in `notices.yaml`; the notices
hub (component `notices`) reads them from `sensor.weather_notices`. Both are about the home
(`weather.warning`, `weather.wind`), at attention `glance`, and open the Ramka's Climate page on its
`warnings` sheet.

- **`weather.warning`**, only with the `warnings` input, while `sensor.weather_warnings` is above 0.
  The most severe warning, the first of the attribute `warnings`, gives the text vars `event` (its
  event, else its headline, else its type; at most 200 characters) and `level` (as the feed names it:
  `yellow`, `orange`, `red`), and `time.expires` (its `expires`, when that is a time with a time zone
  and not before the notice's `since`; otherwise none). Severity `critical` for a red warning, `warning`
  for any other level.
- **`weather.wind`** while `sensor.weather_wind_level` is `strong` or `gale`. Severity `warning`;
  `because` is `[strong]` or `[gale]`; its text var `value` and its `wind` fact are the level's
  `judged` speed in km/h (gusts counted).
- **The hold.** As `binary_sensor.weather_warning` with its `delay_off`, a notice stays 15 minutes
  (900 s) after its cause ends. It keeps `status: active`, its `since`, its last text, facts and
  `time.expires`; its `updated` and `stale_after` move on. The sensor's attribute `held` records when
  the cause ended. A cause back within the hold drops the `held` entry and keeps the first `since`;
  after the hold the notice leaves and both entries go.
- **A source that is not readable**: `sensor.weather_wind_level` not one of its four levels (for
  example `unavailable` or `unknown`) or `strong`/`gale` without a numeric `judged`, and
  `sensor.weather_warnings` not a number. Then no new judgement is made: the notice's `started` entry
  is kept, and a notice that was active is held from that evaluation, so a dropout shows it for at most
  the hold and one unavailable reading does not end it. While the source stays unreadable, `started`
  and `held` are kept also after the hold. Readable again, an active cause brings the notice back
  with its first `since`; an ended one after the hold drops both entries.
- `since` survives a restart: the sensor keeps the start of each notice in its attribute `started`, read
  back through `this`. A restored `started` or `held` entry counts only when it is a time with a time
  zone that parses. A held notice is shown again from the sensor's own last `notices`; without one
  there it is not shown, and its entries run out with the hold.
- The sensor re-evaluates on start, every minute, and when the wind level or the warnings sensor
  changes; each evaluation sets `updated`, and `stale_after` is ten minutes later. It reads only the
  weather component's own `sensor.weather_wind_level` and `sensor.weather_warnings`.
- Without the `warnings` input the sensor is still there and judges the wind only, so the hub does not
  report it as missing.
- The hub drops a notice whose `time.expires` is past, so a `weather.warning` that carries the
  warning's end leaves at that end, also within the hold.
- The sensor is excluded from the Recorder: its notices change every minute.
