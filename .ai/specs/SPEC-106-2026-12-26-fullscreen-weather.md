# SPEC-106 Full-screen weather for Ramka NG

Status: approved 2026-12-26. Requested by the owner. Extends SPEC-072.

## Goal

Home Assistant supplies measurements and the hourly forecast. Ramka adds a full-screen
day and night comparison, hourly rain chances and local observation maps to Ambient.
Any home can choose these views per screen without writing a JavaScript adapter.
The layout belongs to Ramka. Each home chooses its own sources, map centre and labels.

## Devices and integrations

An existing NG screen and HA 2026.12.2. No new runtime or account. A home choosing
the forecast sets up an hourly sensor using the existing Open-Meteo example in the
Ramka README. The optional weather entity supplies current conditions in Celsius.
Map views contact RainViewer for rain or EUMETSAT for satellite imagery from the
browser. Enable only with suitable coverage and permission to use those services.
Use a public town centre. The user must check coverage and third-party terms.

## Inputs

Optional mapping `ng.screens[].weather_widget`, absent by default. Example:

```yaml
weather_widget:
  city: Central
  views: [weather, radar, clouds]
  entity: sensor.hourly_forecast
  days: 5
  current: true
  night: true
  precipitation: true
  lat: 48.14
  lon: 11.58
  zoom: 2.5
  places: [[48.29, 11.48, North]]
  history: true
  cloud_history: true
```

City is a required label. Views is a nonempty selection, default [weather].
Forecast requires an hourly sensor. Days is an integer 1–5, default 5. The three
display flags default to true. Map views require numeric latitude and longitude.
Zoom is a crop factor from 1 to 5, default 1. Optional places are latitude,
longitude and label triples. Both two-hour animation switches default to false.
An optional local square radar background uses a local image URL and credit.
The hourly entity must match the chosen location and HA time zone.

## Provides, consumes and ownership

No new entities. Additive card configuration on custom:ramka-app. Use the existing
rotation helper and Settings screen to include or remove available weather views.
Read the chosen HA sensor and existing current weather. Managed dashboard and
card files, instance screen inputs, local feed and optional background. Never
request an excluded map source. No private locations or images in the catalog.

## The page Weather (ramka 0.60.0)

Requested by the owner on 2026-12-26: the views were only in Ambient. A screen with `weather_widget` has them also as the page
Weather of the dashboard, with its own entry in the rail and one switch entry per view. No further input. Ambient's rotation does
not decide what the page offers. A map is loaded only when its view is opened.

The forecast is the very view Ambient shows, in its proportions and with all it says: it is read from across the room here too
(the owner's decision on 2026-12-27, after a trial of smaller tiles). A day has its sky's light in the corner, two colours on a
mixed one, and the chosen one an outline (the design system, Tiles and charts).

## Compatibility and notices

Existing homes keep their rendered output and rotation. Retain the JavaScript
factories for custom setups. Document opt-in and removal in UPGRADE.md.
Stale or missing data are labelled on the screen. No new notices or actions.

## Tests and limits

Check catalog validation, render two screens independently, test NG navigation,
forecast options, coordinate bounds, map selection, disabled network sources,
and render browser previews with synthetic data. Coverage outside the providers'
footprints is unverified. No new weather service, location lookup, runtime editor
for coordinates, production rollout or release.

## Amendment 1: the map under the rain radar (2026-12-27)

Requested by the owner after a first home ran the radar without `background`: a dry day showed town names on an empty card, and nobody had
said that a map was possible. The option existed; making the picture was left to the home, and the README named it "optional radar image".

- `tools/radar_map.py <new.webp> --screen <id> [--inputs <file>] [--tiles <TileJSON>]` draws the picture for the point and zoom of a
  `weather_widget`. It ends with `ok <path> <bytes> bytes, credit: <credit>` or `FAIL <reason>` and exit 1. It never overwrites a
  picture and saves none when a tile is missing or empty.
- The tool is run by hand and is not a part of `render`: a render stays without network and browser.
- The README says what the view looks like without the map. The skills `set-up-ramka-ng` and `add-component` and the home template
  have the agent name left-out options that a person sees, and look at a view in its quiet state too.
- The card, the inputs and the rendered output do not change. No new component version.

Alternatives: live map tiles in the card (one more service while the view is open, and a card change); shipping pictures in the catalog
(they belong to one place, and places of homes do not enter the catalog).
