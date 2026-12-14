# weather: field notes

What a home needs to know beyond `component.yaml`. The wind status and the official warnings are
described in `UPGRADE.md` (0.3.0).

## Notices (0.4.0, attention 0.5.0)

weather raises two kinds of home notice (SPEC-076, SPEC-078), declared in `notices.yaml`; the notices
hub (component `notices`) reads them from `sensor.weather_notices`. Both are about the home
(`weather.warning`, `weather.wind`), and open the Ramka's Climate page on its
`warnings` sheet.

- **`weather.warning`**, only with the `warnings` input, while `sensor.weather_warnings` is above 0.
  The most severe warning, the first of the attribute `warnings`, gives the text vars `event` (its
  event, else its headline, else its type; at most 200 characters) and `level` (as the feed names it:
  `yellow`, `orange`, `red`); `because` is `[<level>]` for one of those three (none for another level),
  translated under `notice.warning.because`; and `time.expires`, its `expires` when that is a time with
  a time zone still ahead of the evaluation, otherwise none. The feed is read every 15 minutes and can
  still list a warning that has ended; the hub drops a notice whose end has passed, so such a notice
  carries no end. Severity `critical` for a red warning, `warning` for any other level. Attention
  `interrupt` for a red warning (kind revision 2, ceiling `interrupt`), `glance` for any other level; a
  home lowers it with `script.domosenso_notice_set_policy` (`kind: weather.warning`, `attention: glance`).
  A surface that wakes for `interrupt` (the classic Ramka from ramka 0.42.0 with notices 0.2.0) can
  light a dark screen for a red warning. Quiet hours (off by default) limit this, and setting the kind's
  policy to `glance` switches it off. The hub's daily cap `interrupts_per_day` does not limit it: the cap
  counts `presented` receipts, and the Ramka sends none for its banners.
- **`weather.wind`** while `sensor.weather_wind_level` is `strong` or `gale`. Severity `warning`, attention `glance`;
  `because` is `[strong]` or `[gale]`; its text var `value` and its `wind` fact are the level's
  `judged` speed in km/h (gusts counted).
- **The hold.** As `binary_sensor.weather_warning` with its `delay_off`, a notice stays 15 minutes
  (900 s) after its cause ends. It keeps `status: active`, its `since`, its last text, facts and
  `because`, but its attention is `glance` even if it was `interrupt`: a red warning that is over
  raises no banner and wakes no screen; its `updated` and `stale_after` move on, and it carries no `time.expires`, so the hub keeps
  it past the warning's own end. The sensor's attribute `held` records when
  the cause ended. A cause back within the hold drops the `held` entry and keeps the first `since`;
  after the hold the notice leaves and both entries go.
- **A rise in level starts a new `since`.** All official warnings share the id `weather.warning`, and
  `strong` and `gale` share `weather.wind`; the hub keeps a dismissal while a notice's `since` is
  unchanged. So while a notice is active or held, a level above the last one (`yellow` < `orange` <
  `red`; `strong` < `gale`) starts a new `since`, and a dismissed yellow warning or strong wind does
  not hide an orange or red warning or a gale. A lower level keeps `since`; the attribute `levels`
  records the last level of each notice, and goes with its `started` entry. A level the kind does not
  declare keeps `since` and the last known level.
- **A source that is not readable**: `sensor.weather_wind_level` not one of its four levels (for
  example `unavailable` or `unknown`) or `strong`/`gale` without a numeric `judged`, and
  `sensor.weather_warnings` not a number. Then no new judgement is made: the notice's `started` entry
  is kept, and a notice that was active is held from that evaluation, so a dropout shows it for at most
  the hold and one unavailable reading does not end it. While the source stays unreadable, `started`
  and `held` are kept also after the hold. Readable again, an active cause brings the notice back
  with its first `since`; an ended one after the hold drops both entries.
- `since` survives a restart: the sensor keeps the start of each notice in its attribute `started`, read
  back through `this`. A restored `started` or `held` entry counts only when it is a time with a time
  zone that parses, a restored `levels` entry only when it is one of the kind's levels. A held notice is shown again from the sensor's own last `notices`; without one
  there it is not shown, and its entries run out with the hold.
- The sensor re-evaluates on start, every minute, and when the wind level or the warnings sensor
  changes; each evaluation sets `updated`, and `stale_after` is ten minutes later. It reads only the
  weather component's own `sensor.weather_wind_level` and `sensor.weather_warnings`.
- Without the `warnings` input the sensor is still there and judges the wind only, so the hub does not
  report it as missing.
- The sensor is excluded from the Recorder: its notices change every minute.
