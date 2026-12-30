# Compatibility: the contract surface of Domosenso

What a home, another component or a tool outside this repository relies on, and how much each may
change. Modelled on Open Mercato's `BACKWARD_COMPATIBILITY.md`
([research](research/2026-10-20-domosenso-architecture.md) §1). A change to anything listed here
needs a spec in `.ai/specs/` first (AGENTS.md, spec-first).

## Levels

| level | what may change |
|---|---|
| **FROZEN** | nothing, short of a new major version with a migration every home runs |
| **STABLE** | nothing that breaks a home without the deprecation protocol below; additions are free |
| **ADDITIVE-ONLY** | new values, keys or fields may be added; none is removed, renamed or given a new meaning |

Versions are per component (`version:` in `component.yaml`, semantic versioning). While a
component is `0.x`, a minor version counts as the "next version" of the protocol.

## Surfaces

### Distribution

| surface | level |
|---|---|
| Tag scheme `<component>/<version>`, e.g. `bermuda-presence/0.1.0` | FROZEN |
| Remote package URL `github://zerostorypoints/domosenso/components/<id>/<path>@<component>/<version>` (ESPHome device files, `dashboard_import`; at most 255 characters) | FROZEN |
| Component ids (the directory name, `^[a-z0-9]+(-[a-z0-9]+)*$`) | FROZEN |
| Device ids (`devices/<id>.yaml`) | STABLE |
| Printable enclosures `devices/enclosures/<id>/` with `README.md`, `stl/`, `3mf/`, `preview/` ([SPEC-036](../.ai/specs/SPEC-036-2026-11-05-printable-enclosures.md)) | ADDITIVE-ONLY |
| Served enclosure previews `/enclosures/<id>/<name>.png` on domosenso.org, from `devices/enclosures/<id>/preview/<name>.png` ([SPEC-036](../.ai/specs/SPEC-036-2026-11-05-printable-enclosures.md)) | STABLE |
| Device dimensions: the field `dimensions` in `devices/<id>.yaml` (`drawing`, `items` with `key`, `label`, `value`, `unit`, `tolerance`, `approximate`, `source`, `ref`, `checked`, `note`) and the drawings `devices/dimensions/<id>.svg`; a published key letter keeps its meaning, the values are data ([SPEC-040](../.ai/specs/SPEC-040-2026-11-07-device-dimensions.md)) | ADDITIVE-ONLY |
| Served dimension drawings `/dimensions/<id>.svg` on domosenso.org, from `devices/dimensions/<id>.svg` ([SPEC-040](../.ai/specs/SPEC-040-2026-11-07-device-dimensions.md)) | STABLE |
| ESPHome `project:` name `domosenso.<component>` (`domosenso.bermuda-presence`, `domosenso.audio-sensor`, additive `domosenso.audio-sensor-pdm` in audio-sensor 0.5.0) | STABLE |
| Card install path `www/domosenso/<id>/<version>/`, served as `/local/domosenso/<id>/<version>/` | FROZEN |

### Manifest (`component.yaml`, `schemas/component.schema.json`)

| surface | level |
|---|---|
| Required fields and their meaning: `id`, `version`, `summary`, `description_key`, `devices`, `host`, `integrations`, `artifacts`, `tested` | STABLE |
| Optional fields (`inputs`, `provides`, `consumes`, `uses_home`, `features`, `local_only`, `photo`, artifact kinds) | ADDITIVE-ONLY |
| `uses_home` (`true` or `"optional"`): the component's templates see `home`, the home inputs file `domosenso.yaml` names under `home_inputs` (`rooms`, each with an optional HA `area` defaulting to its id, the id `outside` reserved; `outside`, with an optional `area`; `weather`; `energy`, optional: a `price` entity and `loads` of `id`, `label`, `meter`, `activity`, optional `active`, `finished`, `estimate`; `devices`, optional ([SPEC-112](../.ai/specs/SPEC-112-2026-12-27-one-list-of-devices.md)): each `id`, `kind`, optional `name`, `area`, `meter` {`energy`, `power`, `voltage`, `current`}), and `room_name(room)`. `true` fails `render` without the file; `"optional"` renders with `home` None. `render` validates the file's shape and does not check its entities against a running Home Assistant | ADDITIVE-ONLY |
| `inputs`: each input's name, type and default | STABLE; new optional inputs are free, a new required input is a breaking change |
| `media_player_contract` of the Ramka: `required` / `optional` | STABLE; moving a feature from optional to required is a breaking change |
| Scene files (`schemas/scene.schema.json`, `scenes/README.md`) and device files; the device fields `tested` (`homes`, `note`) and `tablet` (`css`, `dpr`, `orientation`, `charge_limit`, `companion_app_tested`, `webview_tested`; only on a device of `ramka`) ([SPEC-011](../.ai/specs/SPEC-011-2026-10-22-onboard-home-v2.md)) | ADDITIVE-ONLY |
| Match rules (`match:` in device files, `kinds/<kind>.yaml`, the `rule` of `schemas/device.schema.json` and `kind.schema.json`): field names and meaning ([SPEC-010](../.ai/specs/SPEC-010-2026-10-22-recommend-from-ha.md)); the rules themselves are data and change freely | ADDITIVE-ONLY |
| Device categories (`categories/<id>.yaml`, `schemas/category.schema.json`, [SPEC-028 Amendment 5](../.ai/specs/SPEC-028-2026-11-01-floorplan.md)): the category ids (`plants`, `media`, `mobile`, `radio`, `security`, `climate`, `light`, `shading`, `other`), the fields (`order`, `names`, `colour`, `marker`, `placeable`, `fallback`, `hub`, `extra_role`, `kinds`, `devices`, `match` with SPEC-010's rule fields plus `only_entity_domain`, `marker` and `extra_role: false`), the test (an override, else the first category by `order` whose rules or hub test match, else the fallback; then the device's further roles: every later category marked `extra_role` that matches, by its rules not marked `extra_role: false`) and the CSS variables `--floorplan-<id>`; `tools/domosenso_cli/categories.py` and the floor plan card's `lib/categories.js` implement it, and `components/floorplan/cards/lib/categories.json` is generated (`tools/category_index.py`), not a contract. The rules, colours and names are data and change freely | ADDITIVE-ONLY: a new category or field is additive; renaming or removing an id is breaking (plans store ids) |
| `templates/instance/**.j2`: rendered once by `domosenso add` into `config_dir/<path>` with the home's inputs, never overwritten, recorded in the lock as layer `instance`, not stamped | ADDITIVE-ONLY |
| `artifacts.services` items ([SPEC-015](../.ai/specs/SPEC-015-2026-10-27-add-component-end-to-end.md)): `name`, `kind` `container` (`compose`, `files`, `env_example`, `image` or `build: true`) or `firmware` (`repo`, `version`, `asset`, `flash`, `setup`) or `host` ([SPEC-064](../.ai/specs/SPEC-064-2026-12-05-screen-host.md): `root`, `install`, `setup`; installed on a separate Linux machine by its own script); a container's files, and a host service's whole `root` with its folders, copied once by `add` to `services/<name>/`, layer `instance`; a plain path (a tag from before SPEC-015) ignored by the tools | ADDITIVE-ONLY |
| The screen content contract ([SPEC-065](../.ai/specs/SPEC-065-2026-12-05-media-screen.md)): `sensor.<prefix>_screen_content` with `screen_content: 1`, `component`, `label`, `path`, `classes`; a screen refuses a higher `screen_content` it does not know | FROZEN |
| `artifacts.esphome.devices` (`template`, `each`, `file` with `<field>` placeholders) rendered once by `add` per item into `esphome_dir/<file>` with the globals `item` and `component`, layer `instance`; `artifacts.esphome.secrets` ([SPEC-015](../.ai/specs/SPEC-015-2026-10-27-add-component-end-to-end.md)) | ADDITIVE-ONLY |

### Assistant metadata (SPEC-029; unreleased)

| surface | level |
|---|---|
| Optional manifest `assistant: {version, definition, bindings}`; version 1 | ADDITIVE-ONLY |
| Private managed `<config_dir>/domosenso/assistant/<id>.yaml`, schema 1, pinned component identity, definitions, translations and typed bindings | STABLE |
| Capability id + revision, query/answer type pairs and allowlisted evaluator semantics | STABLE; a meaning change requires a new revision and negotiated dual support |
| `meta.assistant.*` translation keys | ADDITIVE-ONLY; English fallback, en/de/pl catalog coverage |
| Optional canonical capability `client` authoring annotations and private derived `domosenso/assistant-metadata/<id>.yaml`, schema 2 ([SPEC-037](../.ai/specs/SPEC-037-2026-11-05-shared-home-native-metadata.md)); normalized subject/room aliases; generic `measurement.v1` evaluator | Unreleased native surface; schema-1 fields/paths/validators stay STABLE and unchanged. Requires matching future Bridge projection; not compatible with the historical independent-definition schema-2 prototype |

Definitions cannot contain executable prompts, service calls or code. Their fact sources must be
listed in the owning manifest's `provides`, `upstream` or declared `consumes`. Rendered bindings
contain only declared typed roles, never the full input object or live readings. They are not
Home Assistant packages or files under `www`. The normal lock, dirty-render ownership, deployment
plan and rollback cover their bytes. Homes without assistant metadata retain existing output.

The separate Frame HA bridge and app negotiate capabilities, filter endpoint and HA permissions,
and evaluate live evidence. Installing metadata is not permission to read its sources. Legacy
protocol 1 and its three topics remain supported. See [assistant setup](ASSISTANT.md).

### Ramka wake application (SPEC-030; unreleased)

Optional `tablet_wake_package` is STABLE, default `io.homeassistant.companion.android`.
The existing wake script launches a configured alternative app without consulting Companion's
importance sensor. Screen commands, radar policy and all existing entity surfaces are unchanged.

### Entities a component provides

#### BLE reception (SPEC-060, SPEC-061 and SPEC-062)

Floorplan accepts the optional `sensor.floorplan_ble_reception` on the Home Assistant instance
serving the card. State `ready` publishes one observation with time-zoned ISO `window_start`
and `window_end`, receiver area IDs in `receivers`, and `devices` with `label`, per-area
integer `counts`, and optional `provisional`. This shape remains valid for static providers.
The recorder adds optional per-area `minutes`, device `available` and `coverage_incomplete`, and `coverage` with
`expected_polls`, `successful_polls`, `incomplete_polls`, `incomplete_areas`, and
`offline_receivers`. This interface is additive-only. It carries no device or receiver selectors.
The optional `devices[].latest_window` publishes the last completed minute with time-zoned ISO
`start` and `end`, per-area nonnegative integer `counts` and boolean `coverage_incomplete`.

Optional `household.people` holds `id`, `label`, six-digit hex `colour`, and booleans
`tracked` and `provisional`. `household.windows.hour` and `household.windows.day` share
the report's completed window end and expose `start`, `end`, `coverage_incomplete` and
`people` keyed by tracked member ID. Each member has assigned per-area integer `minutes`,
`ambiguous_minutes` and `no_sample_minutes`. In a minute with a unique positive leader, one
member can contribute at most one minute. Older providers and readers retain their original
behaviour.


Each entry in a manifest's `provides.entities` carries its own `stability:` (`frozen`, `stable` or
`additive-only`); the manifest is the source, this page states the rules.

- The **entity id or pattern** (`sensor.presence_<area slug>`, `input_select.<prefix>_mode`) is the
  contract, placeholders included. The slug rule is Home Assistant's: it transliterates
  (`Küche` → `kuche`).
- **Option values of a select or a state set** are part of the entity: `input_select.<prefix>_mode`
  (`off, ambient, controls, calendar`) and `input_select.<prefix>_ambient`
  (`climate, air, plants, photos, status`, in rotation order) are FROZEN.
- **Attributes** a component sets as a marker (`component:`, `area:` on the presence sensors) are
  STABLE.
- **Events** (`esphome.atom_button` with `room`, `click`) carry their own level in the manifest.
- Entity ids Home Assistant builds from a device's area and names
  (`light.<area>_ble_proxy_<room>_led`) are declared, not promised: a Home Assistant release can
  change the rule. Entities under `upstream:` belong to another integration and are not ours to
  freeze.
- An `additive-only` sensor may gain state values (`sensor.<player>_audio_quality`); consumers must
  treat an unknown value as "other".

For opted-in plants ([SPEC-041](../.ai/specs/SPEC-041-2026-11-07-plant-reading-sources.md)),
`sensor.<plant>_reading_{moisture,conductivity,illuminance,temperature}` are stable recorder identities.
`domosenso_reading_status` on the plant identifies its report metadata entity. Its `readings` map
uses the plant measurement keys and carries the last valid `at` timestamp, numeric `value` and
current `available` flag. `domosenso_legacy_moisture_history` optionally gives the earlier
`statistic_id` and `before` cutover time. Existing sensor bindings retain their behaviour.

A plant's `medium` input ([SPEC-048](../.ai/specs/SPEC-048-2026-11-11-plants-hydroculture.md)) takes
`soil` (default) or `hydroculture`; the plant attribute `domosenso_medium: hydroculture` is
ADDITIVE-ONLY (a new value may come; consumers treat an unknown one as soil).

For Pocket's Wi-Fi survey ([SPEC-045](../.ai/specs/SPEC-045-2026-11-11-pocket-wifi-survey.md)),
`sensor.domosenso_wifi_reading` is STABLE: its state is a reading's one-time code, its attributes
`scans`, `user_id` and `at`. The event `domosenso_wifi_reading` with data `{code, scans}` (each scan's
values as text: `t`, `ssid`, `bssid`, `rssi`, `noise`, `channel`, `standard`, `rx`, `tx`, `mac`) and the
Shortcuts' names and input JSON `{code, n, mode, return}` are ADDITIVE-ONLY; the route `#/wifi-survey`
is STABLE.

### Notices ([SPEC-076](../.ai/specs/SPEC-076-2026-12-10-home-notices.md); draft)

| surface | level |
|---|---|
| `schemas/notice.schema.json`: the fields of a notice and their meaning, version field `notice: 1`; a consumer ignores fields it does not know; a breaking change is `notice: 2` with the old shape served beside it for one version | ADDITIVE-ONLY |
| The enumerations: class (`condition`, `event`, `reminder`, `activity`, `suggestion`, `question`), status, severity, attention, certainty, subject type, action type, action style, confirmation (`none`, `confirm`), action state status (`pending`, `completed`, `failed`), response (including `restore`, added by SPEC-083) | STABLE |
| `quantities/<id>.yaml` ids (`temperature`, `humidity`, `co2`, `pm2_5`, `voc`, `nox`, `noise`, `illuminance`, `power`, `soil_moisture`, `wind`) | STABLE; new ids are free |
| Optional manifest `notices: {version, definition}` and the shape of `notices.yaml` (`schemas/notices.schema.json`); version 1 | ADDITIVE-ONLY |
| Optional `quantity` and `subject` on entries of `provides.entities` and `consumes` (typed `provides` and `consumes`, `schemas/component.schema.json`) | ADDITIVE-ONLY |
| `schemas/receipt.schema.json`: the fields of a receipt; no version field of its own, it follows `notice: 1` | ADDITIVE-ONLY |
| A kind of a component (`stability`: `stable`, `additive-only` or `experimental`; integer `revision`) | its own `stability`; a breaking change needs a higher `revision` |
| The hub ([SPEC-077](../.ai/specs/SPEC-077-2026-12-10-notices-hub.md); draft): entity ids `sensor.domosenso_notices` (attributes `notices`, `dropped`, `kinds_index`, `responses`), `sensor.domosenso_notice_receipts`, `sensor.domosenso_notice_policy`, `sensor.domosenso_notice_kinds`, `script.domosenso_notice_respond`, `script.domosenso_notice_set_policy` and their attributes | ADDITIVE-ONLY |
| The events `domosenso_notice_response` (a receipt) and `domosenso_notice_policy` (`{kind, attention, quiet_exempt}`) and their payloads | ADDITIVE-ONLY |
| The optional `hub` object of a notice read from the hub: `{attention, hidden, hidden_until, acknowledged, stale}` | ADDITIVE-ONLY |
| `www/domosenso/notices/kinds.json` and `www/domosenso/notices/<lang>.json` | ADDITIVE-ONLY |
| Hub helper ids `input_boolean.domosenso_notices_quiet_hours`, `input_datetime.domosenso_notices_quiet_from`, `input_datetime.domosenso_notices_quiet_until`, `input_number.domosenso_notices_interrupts_per_day` | STABLE |
| The first producers ([SPEC-078](../.ai/specs/SPEC-078-2026-12-11-notices-first-producers.md); draft): entity ids `sensor.climate_air_notices`, `sensor.plants_notices`, `sensor.weather_notices`, `sensor.ramka_notices`, their state (the number of notices) and attributes `component` and `notices`; `started` and `held` are the producer's own bookkeeping | ADDITIVE-ONLY |
| The component `energy` ([SPEC-100](../.ai/specs/SPEC-100-2026-12-24-energy.md)): the ids `sensor.energy_*` its manifest lists, their states, units and signs (battery above zero gives, grid above zero buys), the verdicts `now`, `wait`, `any`, `unknown`, and the cards' config `hours`, `parts`, `period` (`now`, `today`, `week`, `month`) | STABLE |
| The attributes of those entities: `component`, `basis`, `source`, `sign`, `mode`, `prices` [{`start`, `end`, `price`}], `loads` [{`id`, `label`, `verdict`, `start`, `saving`, `reason`, `since`}], `appliances` [{`id`, `label`, `running`, `phase`, `ends`, `since`, `finished`}], `measured_by`, `cheap_below`, `dear_from`, of `sensor.energy_meters` `grid` {`bought_total`, `sold_total`, `phases`, `voltages`} and `green` {`given_total`, `taken_total`, `phases`, `voltages`}, both also with what else the meter reads (the names of the input `meters`), of `sensor.energy_solar_forecast` `hours` [{`start`, `kwh`}], `peak_power`, `weather` and `provider`, and the `reason` codes | ADDITIVE-ONLY |
| The component `installation-diagram` ([SPEC-102](../.ai/specs/SPEC-102-2026-12-26-installation-diagram.md)): the ids `sensor.installation_<block>_power` with their unit and signs, `sensor.installation_diagram` and its states `on_grid`, `outage`, the values of `certainty` | STABLE |
| The attribute `diagram` of `sensor.installation_diagram` | ADDITIVE-ONLY |
| The component `appliances` ([SPEC-101](../.ai/specs/SPEC-101-2026-12-25-appliances.md)): the ids `sensor.appliances_<id>` and their states `off`, `ready`, `delayed`, `running`, `paused`, `done`, `error`, `offline`; of a `speaker` `playing`, `paused` (its player's pause, no open run), `ready`, `off`, `offline`; of an `air_conditioner` ([SPEC-106](../.ai/specs/SPEC-106-2026-12-26-air-conditioner.md)) `off`, `cool`, `heat`, `heat_cool`, `auto`, `dry`, `fan_only`, `offline`; of a `battery` `charging`, `discharging`, `idle`, `offline`; of a `tv` ([SPEC-110](../.ai/specs/SPEC-110-2026-12-27-tv.md)) `on`, `off`, `offline`; of a `floor_heating` and a `water_heater` `heating`, `idle`, `offline`, and of a `floor_heating` that names its thermostat `off`; of a device of the home inputs that nothing tells the work of `no_data`; a `printer_3d` ([SPEC-121](../.ai/specs/SPEC-121-2026-12-29-attention-and-3d-printer.md)) has those of a washer without `delayed`, and the attribute `print` with the entity ids by role | STABLE |
| The attributes of those sensors: `component`, `id`, `kind`, `type` (on a `coffee_machine` only: `automatic`, `portafilter`, `portafilter_grinder` or null), `runs`, `power_min`, `power_max`, `power_typical`, `power_above`, `label`, `order`, `area`, `area_name`, `phase` (`prewash`, `wash`, `rinse`, `spin`, `drain`, `steam`, `dry`, `cool`, `anticrease`), `since`, `ends`, `starts`, `finished`, `last_run`, `door` (`open`, `closed`), `door_entity` (an entity id or null), `contact`, `powered`, `remote`, `controls` {`program`, `temperature`, `spin`, `delay`, `start`, `pause`, `resume`, `stop`}, `readings` {`power`, `voltage`, `current`, `energy`, `temperature`, `humidity`, `water`}. A `speaker` has `player` and lacks `phase`, `since`, `ends`, `starts`, `finished`, `last_run`, `door`, `door_entity`, `remote` and `memory`: absent, not null; its `controls` are {`bass`, `treble`, `loudness`}. An `air_conditioner` lacks these too, and `player` and `controls`; it has `climate`, `last_mode` and may have `readings.compressor`. A `floor_heating` that names its thermostat has `climate`. A `tv` has the attributes of a speaker, its `controls` always empty; `memory` is the rules' own bookkeeping and no surface. Also `automation.appliances_refresh` | ADDITIVE-ONLY |
| Ramka NG with `photo_dir` ([SPEC-113](../.ai/specs/SPEC-113-2026-12-28-ng-photo-captions.md)) has optional per-screen selectors `input_select.<prefix>_ng_<s>_photo_` with suffixes `title` and `date` (`on`, `off`), `exif` (`off`, `on`), `ink` (`light`, `auto`, `dark`), `vignette` and `shadow` (`standard`, `subtle`, `off`). Each defaults to its first option. | STABLE |
| Ramka NG with the input `appliances` (SPEC-101): per screen the helpers `input_select.<prefix>_ng_<s>_appliances_mode` (`list`, `active`, `takeover`) and `input_select.<prefix>_ng_<s>_appliances_motion` (`full`, `calm`, `still`), the word `appliances` in `input_text.<prefix>_ng_<s>_rotation`, `appliance_areas` of a screen in `ng.screens` (area ids, or `unassigned`), and its `appliance_control` (bool, default true; false: that screen sends a machine nothing. It locks the surface and is no permission of Home Assistant) | STABLE |
| Ramka NG with `media_player` (SPEC-111): per screen the helper `input_select.<prefix>_ng_<s>_music_mode` (`home`, `takeover`, `rotation`, `off`); the words `energy_installation` and `energy_forecast` in `input_text.<prefix>_ng_<s>_rotation`. The word `status` there is no screen since 0.64.0 | STABLE |
| The component `energy-meter` ([SPEC-103](../.ai/specs/SPEC-103-2026-12-26-energy-meter.md)): the ids `sensor.energy_meter_<id>_*` and `binary_sensor.energy_meter_<id>_online` its manifest lists, their units and signs (above zero and `energy`: the grid is bought from, a source gives, a device uses) | STABLE |
| The attributes of those entities: `component`, `id`, `role`, `phases`, `model` | ADDITIVE-ONLY |
| Ramka NG config keys `notices` (default `sensor.domosenso_notices`), `notices_respond` (default `script.domosenso_notice_respond`), `notices_strings` (default `/local/domosenso/notices/<lang>.json`) | STABLE |
| The classic Ramka ([SPEC-083](../.ai/specs/SPEC-083-2026-12-11-notices-classic.md); draft): config keys of `custom:notices-card`: `notices`, `notices_respond`, `notices_strings`, `surface`, `mode`, `keep`, `open`, `screens`, `sheets`, `hide_when` | STABLE |
| Config keys `notices` and `notices_strings` of `custom:weather-banner-card` and `custom:weather-warnings-card` (SPEC-083) | STABLE |
| `script.<prefix>_notice_open` (field `page`) and `sensor.<prefix>_notice_demand` (state `none`, `interrupt`, `alarm`; attributes `component`, `count`) of `ramka` (SPEC-083) | ADDITIVE-ONLY |

A consumer ignores fields of a notice or a receipt it does not know. A consumer drops and logs a
notice or a receipt that carries an enumeration value it does not know (class, status, severity, attention, certainty, subject type, action type, action style, confirmation, action state status, response), as it does a
notice of an unknown kind. The hub (SPEC-077) is such a consumer for the notices: it checks class, status,
severity, attention, certainty and subject type, and lists what it drops under `dropped` of
`sensor.domosenso_notices` instead of logging it; action type, action style, confirmation and action
state status are checked by the surface that draws actions. A `notice.*` key is resolved within the translations of the component named by the
notice's `kind`. Entries of `provides.entities` are mappings with a string `id`; entries of
`consumes` are mappings. Breaking for a kind that is not `experimental`, besides removals and changed
keys: lowering its `stability` to `experimental`; on an action kept, a changed `type`, `action`,
`run`, `page` or `sheet`, a `confirmation` weakened from `confirm`, a removed answer option or a
changed `label_key`. Raising `additive-only` to `stable` or `confirmation` from `none` to `confirm`
is not.

### Cards (Lovelace resources)

| surface | level |
|---|---|
| Element names `custom:<name>-card` (ramka: agenda, air, clock-weather, corner-taps, line-style, mains, now-playing, power, photo-frame, plants, rooms, status, tap-button; audio-sensor: ambient-wave, room-meter; floorplan: floorplan; energy: advice, cost, device, devices, flow, meters, now; installation-diagram: installation-diagram) | STABLE |
| `data-own-tap` (SPEC-028): an element so marked handles its own taps; the Ramka's `corner-taps-card` does not treat a tap through it (its composed path) as a tap on the page. The floor plan card's layer chips and its bar (zoom, fit, maps) carry it with `layer_choice: one` | ADDITIVE-ONLY |
| `--ramka-zone-h` (SPEC-083): on the document root `48px` while the classic Ramka's ambient top zone exists (set by `corner-taps-card`'s `zone`), absent otherwise; a card in the ambient sections may subtract `var(--ramka-zone-h, 0px)` from its height. With it, the zone's box `--ramka-zone-x`, `--ramka-zone-y`, `--ramka-zone-w`, `--ramka-zone-r` and `--ramka-zone-title-end`, the right edge of what lies in the zone's left half (the title, the HiFiSync header's group), where the weather banner starts | ADDITIVE-ONLY |
| The window event `domosenso-ramka-zone` (SPEC-083): raised when the zone, its box, its title or the holder of its left half changes | ADDITIVE-ONLY |
| The event `domosenso-device` (SPEC-105): a card of `energy` raises it when a device is tapped; it bubbles, crosses shadow roots and can be cancelled, with the detail {`machine`, `stat`, `rate`, `name`}. A host that takes it calls `preventDefault()`; otherwise `energy-devices-card` opens Home Assistant's own dialog, and on `energy-now-card` the tap stays a tap on the card | ADDITIVE-ONLY |
| The zone's title contract (SPEC-083, `cards/lib/ramka-zone.js`): a card publishes one line with `publishZoneTitle(text \| null, owner)` (or `watchZoneTitle`), clears it when it hides or leaves, and hides the row it replaces only under `:host([data-zone])`; the last published title shows. Cards' key `zone_title` (clock-weather, air, plants) | ADDITIVE-ONLY |
| `--ramka-notice-pill-w`, `--ramka-notice-pill-h` (SPEC-083): on the document root while the classic notice pill shows, how far from the page's right edge it reaches and its bottom edge, each with a 12 px gap; absent otherwise | ADDITIVE-ONLY |
| The window event `domosenso-notice-pill` (SPEC-083): raised when the pill's published box changes | ADDITIVE-ONLY |
| Config keys a card's `setConfig` reads, and their meaning | STABLE; new optional keys are free |
| The floor plan card's sound maps ([SPEC-028](../.ai/specs/SPEC-028-2026-11-01-floorplan.md) Amendment 8): config `sound_rt60` (mid-band RT60, seconds); map ids `spl`, `loudness`, `effect`, `bass`, `band` and the octave (0 = 31.5 Hz … 9 = 16 kHz) remembered per browser; read only from audio-sensor: `sensor.*_spectrum` (31 third-octave dBFS levels) and `sensor.*_spl_offset` with attributes `component`, `spectrum`, `calibrated` | ADDITIVE-ONLY |
| The floor plan card's host keys ([SPEC-028](../.ai/specs/SPEC-028-2026-11-01-floorplan.md) Amendment 10): config `sound_map` (a map id), `sound_octave` (Hz), `sound_live` (boolean), changed in place by `setConfig`; static `soundKeys` | ADDITIVE-ONLY |
| The floor plan card's modes map ([SPEC-087](../.ai/specs/SPEC-087-2026-12-13-room-modes-view.md)): `sound_map: modes` (host-only, never among the map buttons); config `sound_modes_look` (`relief`, `water`, `wind`; default `relief`), `sound_modes_height` (m, default 1.0), `sound_modes_fmax` (Hz, 100–300, default 250), in `soundKeys`; property `frame_source` (a `FrameSource`: `subscribe(type 2 or 3, cb(grid, Map<device id, DataView>)) → unsubscribe`); event `floorplan-modes` (bubbles, composed, at most 10 a second) with `detail = {lead: {f, note, third, index, decay, decaySource, left} or null, ticks: [{f, amp, index}], source: "fine" or "thirds", poorFit, quietLines}`; reads `sensor.*_reverberation_bands`'s state, JSON `{"t20":[11],"edt":[11],"n":[11]}` (octaves 16 Hz–16 kHz, seconds, `null` without events), found by its board's device; type-3 `index` 0–10 is 16 Hz–16 kHz | ADDITIVE-ONLY |
| The floor plan card's turn ([SPEC-087](../.ai/specs/SPEC-087-2026-12-13-room-modes-view.md)): config `sound_turn: auto` (a host's only, not in `soundKeys`: a change reloads the plan) turns the shown space by quarter turns, never mirrored, its longer side horizontal; a speakers' centroid within a third of the long side of a short wall to the left, else (a long wall, the middle) to the top; no speakers: 0 or a quarter clockwise; text upright; off in edit mode. The media-screen deck sets it on every Sound map | ADDITIVE-ONLY |
| Resource type `module`, ES modules without a build step, JSON imported `with { type: "json" }` | STABLE |
| Installed card modules: each relative static import and re-export gets `?v=<hash>` of the whole version directory, and each card's resource URL the same `?v=`; a dynamic `import()` appends its importer's own query (`new URL(import.meta.url).search`) | STABLE |

### Translations

| surface | level |
|---|---|
| Layout `translations/<lang>.json`, `en` as source and fallback, languages `en`, `de`, `pl` | FROZEN |
| Namespaces `meta.*` (catalog text), `ui.*` (rendered dashboards), `card.*` (card runtime), `notice.*` (notice text, [SPEC-076](../.ai/specs/SPEC-076-2026-12-10-home-notices.md)) | FROZEN |
| Keys a card or template uses | STABLE (renaming one breaks a home's override); new keys ADDITIVE-ONLY |
| The English wording | free; it is text, not a contract |

### Tools

| surface | level |
|---|---|
| Renderer delimiters `[[ ]]`, `[% %]`, `[# #]`; Home Assistant's own `{{ }}` / `{% %}` passed through byte-identical | FROZEN |
| Renderer inputs: globals `t(key)`, `inputs`, `lang`, `fail(message)` (ends the render with that message; SPEC-011), `component` (`id`, `version` from the manifest; [SPEC-023](../.ai/specs/SPEC-023-2026-10-30-component-inventory-and-ramka-about.md)); filter `yaml`; test `iso_timestamp` for zoned ISO 8601 timestamps; `*.lang.yaml.j2` → `<name>.<lang>.yaml`, which `domosenso render` puts in a home at `dashboards/<id>.<lang>.yaml` for `dashboard` and at `dashboards/<name>.<lang>.yaml` for any other name ([SPEC-021](../.ai/specs/SPEC-021-2026-10-29-ramka-live-settings.md), amended 2026-10-30: the name has no component prefix, so a component names the template after itself; a clash fails `owned by <id>: <path>`); a template whose output is only whitespace writes no file (ramka's preview dashboard, 2026-10-31); an input set to `null` counts as absent | STABLE |
| First line of a rendered file: `# Rendered by Domosenso from <component>/<version> (<commit>) — do not edit` (`<commit>-dirty` when the catalog had uncommitted changes), written by `domosenso render`; the old form `# Rendered by Domosenso from <component>@<commit> — do not edit` (`domosenso_render.py --stamp`) is read as well, until the next minor version | STABLE |
| Command lines of `domosenso_render.py` (`--home-inputs <file>`), `domosenso_install.py`, `catalog_check.py`, `ha-check.sh` (and its `INPUTS=<file>` and `HOME_INPUTS=<file>` overrides), `esphome-check.sh`, `check-all.sh`, `agents_check.py`, `install_skills.py` | STABLE |
| Output lines agents parse: `fresh: N errors`, `config ok` / `config FAIL`, `ok` / `FAIL <step>`, `all checks passed`, `ERROR` / `WARNING` prefixes | STABLE |
| Steps of `check-all.sh` | ADDITIVE-ONLY |

### The `domosenso` command and a home repository

`uv run --project <catalog checkout> domosenso <command>`, run from the home repository's root
(`--home <dir>` otherwise). Every command prints one line per action, then `ok` or `FAIL <reason>`
(exit 0 or 1); `--json` prints the same as one document (`lines`, `data`, `result`, `reason`).
Specified in [SPEC-002](../.ai/specs/SPEC-002-2026-10-21-whole-home-on-domosenso.md).

| surface | level |
|---|---|
| Command lines: `init --catalog [--id <slug>] [--target <name> [--host <user@host>] [--docker <command>] --container <name> --config <dir> --url <url> --token-file <file>]` (SPEC-055), `init --catalog [--id <slug>] --target <name> --kind ssh-haos --host <user@host> --url <url> --token-file <file>` (SPEC-098), `check-target <target>` (SPEC-055), `add <id>@<version> [--catalog-dev]`, `adopt <id>@<version>`, `render [<id>...] [--force] [--catalog-dev]`, `update <id> [--to <version>] [--force]`, `status`, `deploy <target> (--plan \| --apply) [--remove-orphans <path>...] [--prune-resources] [--confirm <hash>] [--allow-dirty]`, `rollback <target> [<deploy id>]`, `snapshot <target> [--out <file>]`, `compare <a> <b> [--explain <file>]`, `verify <target> --baseline <snapshot> [--day-after] [--settle <seconds>] [--no-wait]`, `recommend [--catalog <path or URL>] [--from-ha <target or URL> [--token-file <file>]] [--have <device id or kind>...]`, `discover --from-ha <target or URL> [--token-file <file>] [--domain <domain>...] [--catalog <path or URL>]`, `probe <target or URL> [--token-file <file>] (--install | --read [--wait <seconds>] | --remove)`, `http <target or URL> [--token-file <file>] (--plan | --apply --confirm <hash> | --promote) [--trusted-proxy <cidr>...]`, `thresholds <target> [--prefix <slug>]` (P3: the Ramka's limits and comfort ranges beside climate-air's; lines `limit <reading> <fair|poor> ramka <v> climate-air <v> equal|conflict`, `comfort <room> <key> ramka <v> climate-air <v> equal|conflict`, `missing <entity>`, `unmatched <widget>`; `FAIL <n> to resolve`), `private link`, `private adopt <path>...` ([SPEC-035](../.ai/specs/SPEC-035-2026-11-05-home-private-folder.md)), `areas <target>` ([SPEC-038](../.ai/specs/SPEC-038-2026-11-06-areas-from-home-assistant.md), draft: lines `area`, `unchecked`, `main`, `candidates`, `quick`, `translation` (SPEC-068), `warn`, `fail`; `FAIL <n> to resolve`), and `--json` on each | STABLE |
| `deploy` JSON `data[].plan.deployment` ([SPEC-092](../.ai/specs/SPEC-092-2026-12-17-deployment-classifier.md)), advisory `class` (NONE, UI, CONFIG, SYSTEM) and sorted unique `reasons`. Consumers review unknown codes. Excluded from the confirmation hash. | ADDITIVE-ONLY |
| [start](HOME_ONBOARDING.md) [--agent CLIENT] [--check] [--setup-hooks] [--json] (SPEC-122). JSON always checks without launching or writing. | ADDITIVE-ONLY for options, diagnostic details experimental |
| [context](AGENT_WORKFLOW.md#task-context) --task TEXT [--skill NAME] [--no-skill] [--reason TEXT] [--path FILE] [--spec FILE] [--session KEY] [--json] (SPEC-123). Without a session, reads only. | ADDITIVE-ONLY for options, local guidance and session records experimental |
| [homes](HOME_ONBOARDING.md) [--root DIR] [--json], init --onboard PROFILE [--backup PATH [--snapshot FILE]] (SPEC-120). Plain init retains its existing behavior. | ADDITIVE-ONLY for options, diagnostic details experimental |
| [inspect](INSTALLATION_INSPECTION.md) --backup PATH [--snapshot FILE] [--runtime FILE] or --compare BEFORE AFTER, graph --backup PATH [--source entity_id], both with optional --json (SPEC-119) | ADDITIVE-ONLY for options, diagnostic details experimental |
| [graph](HOME_GRAPH.md) [target or --catalog] [--source entity_id] [--max-age seconds] [--json], read-only operator diagnostics (SPEC-118) | ADDITIVE-ONLY for options, diagnostic details experimental |
| Last line of every command: `ok` or `FAIL <reason>`; exit code 0 or 1 | STABLE |
| `FAIL` reasons agents act on: `hand-edited: <path>`, `home-inputs: <reason>`, `dev render: <paths>: production takes only files rendered from a tag`, `dev render needs --confirm <hash>`, `dev render changed: <path>: render again`, `dev render of <id>, not in domosenso.yaml`, `not managed, differs: <path>`, `owned by <id>: <path>`, `tag <tag> moved: locked <sha>, now <sha>`, `inventory out of date: <path>` (SPEC-023), `<n> unclassified`, `check_config: <n> errors`, `orphan <paths>`, `not an orphan: <paths>`, `not confirmed`, `the plan changed: its hash is now <hash>, not <given>`, `not equivalent: <n> unexplained`, `not verified: <n> failed`, `missing entities: <n>` (`deploy --apply`: required inputs that name what the target does not have), `Home Assistant too old: <id>[, <id>...]` (`deploy --apply`: a component it writes needs a newer Home Assistant than the target's, SPEC-081), `not for Home Assistant OS: <id>[, <id>...]` (`add`, `update`, `deploy --apply` in a home with an `ssh-haos` target; `deploy --plan` prints `not-for-haos <id>`; [SPEC-098](../.ai/specs/SPEC-098-2026-12-23-haos-target.md)), `docker blocked by Protection mode` and `haos: ...` (`check-target`, `init --target`; SPEC-098), `<n> pending` (`verify --no-wait`), `docker needs a password`, `docker is not on PATH`, `docker socket permission denied`, and `api: ...`, `ssh: ...`, `config: ...`, `docker ps exited <rc>: ...` (`check-target`, `init --target`; SPEC-055) (the wording after the colon is free text) | STABLE |
| Lines of `render`, `add`, `update`: `write`, `same`, `dev`, `keep`, `instance`, `instance-kept`, `remove`, `stale`, `current <id> <version>`, `note <text>` (an `UPGRADE.md` line), `adopt <path>`, `requires-ha <id> <ha_min>` (`add`; `update` when it is higher than the locked version's) ([SPEC-081](../.ai/specs/SPEC-081-2026-12-12-minimum-home-assistant.md)) | STABLE |
| Lines of `status`: `managed`, `managed-modified`, `managed-dev` (a file of a `--catalog-dev` render, as the inventory recorded it), `instance`, `unmanaged`, `unclassified` (each `<path>`; `local` files are not listed), `component <id> <locked> newest <newest>`, `integration <name> <version> (manual)`, `service <id> <name> image <reference> (manual)` / `service <id> <name> build (manual)`, `firmware <id> <name> <version> (manual)`, `esphome-secret <key> missing` ([SPEC-015](../.ai/specs/SPEC-015-2026-10-27-add-component-end-to-end.md)), `missing-dashboard-entry <path>`, `unchecked <reason>`, `requires-ha <highest ha_min> <id>[, <id>...]` (the locked components that set it, SPEC-081), `stale <id> (home inputs changed)` (a component rendered from other home inputs; `status` then ends `FAIL <n> stale render(s)`); with `id` in `domosenso.yaml`: `private <folder>` (written with `~`), `private-link <path> missing`, `private-file <path> in repository` (`<esphome_dir>/secrets.yaml` or `<esphome_dir>/*.code.yaml` as a regular file), `private-mode <path> <octal mode>` ([SPEC-035](../.ai/specs/SPEC-035-2026-11-05-home-private-folder.md)). `<esphome_dir>/secrets.yaml` and `<esphome_dir>/*.code.yaml` are `unmanaged` | STABLE |
| Lines of `private` ([SPEC-035](../.ai/specs/SPEC-035-2026-11-05-home-private-folder.md)): `link`, `linked`, `conflict`, `tracked` (each `<path>`), `refused <path>: inside config_dir` (`link`); `adopt`, `tracked`, `exists` (each `<path>`; `adopt`). `FAIL` reasons: `no id in domosenso.yaml`, `<n> not linked`, `<n> not adopted`, `symlinks unsupported`, `the private folder is inside a git repository: <folder>`, `outside the home: <path>`, `inside config_dir: <path>`, `a link: <path>`, `not a file: <path>` | STABLE |
| Plan lines of `deploy --plan` / `--apply`: `add`, `change`, `remove`, `orphan`, `keep` (each `<path>`), `dev-render <path>`, `resource create\|update\|unwanted\|delete <url>` (`update` adds `from <old url>`), `restart: yes\|no`, `hash <plan hash>`, `warning target runs a dev render: <n> files (deploy <id>)`; `missing-entity <input path> <entity id>`, `missing-action <input path> <action>`, each followed by `did-you-mean <id>` when exactly one id of the domain on the target ends in the same name, and `warning inputs not checked: <id>: <reason>` ([SPEC-055](../.ai/specs/SPEC-055-2026-11-22-target-state-in-plan.md)); the hash covers the `missing-*` lines; `--json` `data[0].plan.missing` lists them (`path`, `kind`, `value`, `required`, `suggestion`); `requires-ha <id> <ha_min> target <version>` and `warning ha_min not checked: <id>: <reason>` ([SPEC-081](../.ai/specs/SPEC-081-2026-12-12-minimum-home-assistant.md)), covered by the hash, in `data[0].plan.requires_ha` (`component`, `ha_min`, `target`, `blocks`); `not-for-haos <id>`, covered by the hash and listed in `data[0].plan.not_for_haos` (a key present only when there is one), and `warning installs not checked: <id>: <reason>`, both only in a home with an `ssh-haos` target ([SPEC-098](../.ai/specs/SPEC-098-2026-12-23-haos-target.md)) | STABLE |
| Apply lines: `backup <deploy id>`, `copied <n> removed <m>`, `check_config 0 errors`, `error ...` / `warning ...` (from `check_config`), `restart <target>`, `deployed <deploy id>` or `nothing to deploy`; `rollback`: `restored <n> removed <m>`, `restart <target>`, `rolled-back <deploy id>` | STABLE |
| `snapshot`: `read <part> <n>` per part, `wrote <file>` | STABLE |
| `recommend` ([SPEC-009](../.ai/specs/SPEC-009-2026-10-22-onboard-home.md)): `fits <id>@<version> tested-homes <n\|unknown>`, `missing <id>@<version> tested-homes <n\|unknown> needs <k>`, `needs <id>@<version> <kind> [<device id>,...]`, `optional <id>@<version> <feature\|-> <kind> have\|lacks [<device id>,...]`, `describes <id>@<version>`, `unknown <token> [did-you-mean <id>,...]` (the suggestion added 2026-10-22, additive); `--json` `data`: one object per component (`id`, `version`, `fits`, `describes`, `tested_homes`, `needs`, `optional`); each `needs` and `optional` item has `recommend` and `tested_homes` (`{device id: n or null}` from the device files at the catalog's HEAD, SPEC-011) | STABLE |
| `recommend --from-ha` ([SPEC-010](../.ai/specs/SPEC-010-2026-10-22-recommend-from-ha.md)), before the lines above: `rules <commit> devices <n> kinds <m>`, `scan devices <n> integrations <m>`, `found <device id or kind> <n> via <domain>,...`, `maybe <device id or kind> <n> via <domain>,...`, `unmatched <domain> <n>`; `found` counts as `--have`; a `maybe` also given with `--have` prints no `maybe` line; `--json` top-level `scan`: `rules_commit`, `found` and `maybe` (`{token: {count, via, devices}}`), `unmatched` (`{domain: [device index]}`), `devices` (`name`, `name_by_user`, `manufacturer`, `model`, `model_id`, `sw_version` (SPEC-011), `integrations`, `matches`) | STABLE |
| `discover` ([SPEC-011](../.ai/specs/SPEC-011-2026-10-22-onboard-home-v2.md) §4): `discovered <domain> <n> via <source>,...`, `ignored <domain> <n>`, `configured <domain> <n>`, `failing <domain> <n> <state>`, `catalog <domain> <component>,...`, `integration <domain> <iot_class or -> <integration_type> config-flow yes\|no`, `absent <domain>`; `--json` `data`: `flows` (`handler`, `source`, `step_id`, `title_placeholders`), `entries` (`domain`, `source`, `state`, `disabled_by`, `title`), `manifests` (`{domain: {name, integration_type, iot_class, config_flow, documentation} or null}`) | STABLE; new line kinds ADDITIVE-ONLY |
| `probe` (SPEC-011 §7.3): `copied <n>`, `resource create\|update <url>` (`update` adds `from <old url>`), `dashboard create\|delete domosenso-probe`, `open /domosenso-probe/0`, `removed <n>`, `warning <text>`, and from `--read` `probe viewport <w>x<h> dpr <r> screen <W>x<H> orientation <o> webview\|chromium <major or -> json-modules yes\|no dvh yes\|no user admin\|non-admin`; `FAIL no report within <s> s`; `--json` `data`: the card's report (`viewport`, `dpr`, `screen`, `orientation`, `chromium`, `webview`, `dvh`, `json_modules`, `admin`). The probe's files under `www/domosenso/_probe/`, its resource and its dashboard are not a contract | STABLE |
| `http` ([SPEC-012](../.ai/specs/SPEC-012-2026-10-22-remote-access.md) §3): `http <key> <old json> -> <new json>`, `restart: yes`, `hash <hash>`, `nothing to change`, `pending waiting revert-at <time>`, `configured restart: yes\|no`, `active <slot>`, `revert-at <time\|->`, `stable`, `nothing to promote`; `FAIL` reasons `the plan changed: its hash is now <hash>, not <given>`, `the pending config failed its trial: <message>` | STABLE |
| `floorplan` ([SPEC-028](../.ai/specs/SPEC-028-2026-11-01-floorplan.md)): `floorplan pull <target> [--out <file>]` prints `read floor <id or -> rooms <n> points <m>` per floor and `wrote <file>` (default `domosenso/floorplan.json`; the file's `source` is kept); `floorplan push <target> (--plan \| --apply) [--confirm <hash>]` prints `dashboard create floorplan` (the dashboard is missing; it is created with `allow_single_word`), `room add\|change\|remove <floor> <area_id>`, `point add\|move\|change\|remove <floor> <device or entity id>` (`change`: only the point's `category` override, its joined devices, `also`, or its router-client `mac` changed), `open change <floor>` (the floor's open spaces changed), `sound change <floor>` (the floor's speakers or ceiling, or the height `z` of any of its points, changed, Amendment 8), `openings change <floor>` (the floor's doors, windows and doorways changed, Amendment 9), `wifi change <floor>` (the floor's walls, access points, height, slab or opening materials changed, or which of its rooms are outdoors, SPEC-044), `wifi samples <n>` (the Wi-Fi samples differ; `n` their count after the push), `area missing <area_id>`, `hash <hash>`, and with `--apply` `backup <file>` (`.domosenso/floorplan/<target>-<timestamp>.json`, when the dashboard had a saved config) and `pushed`; the save replaces the whole `floorplan` dashboard config; `nothing to push` (no `hash`) when the plan equals the target's. `--plan` or `--apply` is required with `push` and refused with `pull`, `--out` goes with `pull`. Only Home Assistant's own not-found answer for the dashboard config means "no plan"; any other failure ends the command. `FAIL` reasons: `push needs --plan or --apply`, `--out goes with pull`, `--plan, --apply and --confirm go with push`, `no floorplan dashboard on <target>`, `no plan on <target>`, `no plan in domosenso/floorplan.json; pull or write one first`, `cannot read <file>: <reason>`, `cannot write <file>: <reason>`, `schema <n> not supported`, `open space on floor <id or ->: <area> is not a room of the floor\|<area> twice`, `duplicate floor_id: <id or ->`, `duplicate area_id on floor <id or ->: <area_id>`, `duplicate point: <device or entity id>`, `point <key>: mac malformed`, `mac linked twice: <mac>` (SPEC-047), the Wi-Fi refusals of SPEC-044 (`wall on floor <f>: <at> is not on a room edge`, `unknown material <id>`, `material <id> does not fit a <kind>`, `access point on floor <f>: <key> is not a point of the floor`, `access point twice: <key>`, `access point <key>: bands empty or unknown`, `access point <key>: tx <band> out of range`, `mount out of range`, `height out of range`, `sample <i>: floor <id> not in the plan`, `sample <i>: dbm out of range`, `more than 2000 samples`, `outdoor: <id> is not a room`, `outdoor: <id> twice`, `steering_dbm out of range`; SPEC-045's `sample <i>: <key> only with source phone`, `sample <i>: more than 20 scans`, `sample <i>: spread out of range`, `sample <i>: scan <j> <dbm, rx, tx or mhz> out of range`), `plan on <target>: <reason>` (the plan in Home Assistant does not validate), `area missing: <ids>` (after one `area missing <id>` line each), `changed on target since pull: <n> rooms, <m> points` (against `.domosenso/floorplan/<target>.pulled.json`, checked again after the confirm), `the plan changed: its hash is now <hash>, not <given>`, `floorplan production needs --confirm <hash> when it does not run on a terminal`, `not confirmed`. `push production --apply` asks for the word `production`, or takes `--confirm <hash>`, as `deploy` does. `floorplan preview <target> [--port <n>] [--no-open]` (Amendment 6) reads the target read-only, serves the rendered card on 127.0.0.1 behind a random key and prints `read <target>: areas <n> devices <n> entities <n> states <n>`, `preview <url>`, `wrote domosenso/floorplan.json` per save, `refused <type>` per refused call, `stopped`; `FAIL` reasons add `no floorplan card rendered: <path> (render first)` and `port <n> in use`. `floorplan survey <target> [--port <n>] [--no-open] [--interface <if>]` (SPEC-044) serves the same page with the card config `survey: true`, reads the laptop's Wi-Fi link every 2 s and prints `read <target>: …` as `preview`, `survey <url>`, `link <band> <channel> <dbm> dBm` every 30 s, per tap `sample <floor or -> <x> <y> <band> <dbm> dBm <ap or ->` and `wrote domosenso/floorplan.json` (the sample appended to `wifi.samples` with `source: "survey"`), or `sample skipped too few readings` (fewer than 3 of the 5 readings on their majority band) or `sample skipped plan has 2000 samples`, and `stopped`; its page's routes behind the key: `GET /survey/link` answers `{"link": {band, channel, dbm, noise, bssid} or null}`, `POST /survey/sample {floor_id, x, y}` waits for the next 5 readings and answers `{"sample": {...}}` or `{"sample": null, "skipped": <reason>}` (400 with the reason for a bad body or a sample the plan refuses); a save from the page keeps the file's `wifi.samples` (only the survey adds samples); nothing is written to Home Assistant (its client trackers are read with one REST GET of the states per sample without a BSSID); `--interface` goes with `survey` only. `FAIL` reasons add `no Wi-Fi interface` (no MAC for the interface), `Wi-Fi is off` (no link at start) and `--interface goes with survey` | STABLE; new lines ADDITIVE-ONLY |
| `compare` and `verify`: per part `ok <part> (<n>)` or `FAIL <part>: <n> differences` followed by `<kind> <part> <id> [detail]` for each difference; `explanations <file> (<n>)`; `warning stale explanation <part> <id>`; the last line before `ok` is `equivalent` (`compare`) or `verified` (`verify`). Kinds: `only-in-a`, `only-in-b`, `unique-id-differs`, `not-loaded`, `config-differs`, `options-differ`, `state-changed`, `newly-unavailable`, `log-error`, `resource-missing`, `resource-duplicate`, `profile-language`, `silent-failed`, `pending` (`verify --no-wait`, no detail) | STABLE; new kinds and parts ADDITIVE-ONLY |
| Lines of `history <target> --plan \| --apply [--cost <cost>=<counter> --prices <file>] [--confirm <hash>]`: `fill <entity> from <source> <n> hours since <date>`, `waiting <entity>`, `skipped <entity>: <why>`, `nothing to fill`, `filled <entity> <n> hours`, `hash <hash>` | additive only |
| `verify` waits ([SPEC-055](../.ai/specs/SPEC-055-2026-11-22-target-state-in-plan.md)): `wait running <seconds>` first, when Home Assistant was not `RUNNING` at the first read; `settled <n> after <seconds>` when entities that were `unknown` or `unavailable` came back within the settle window (`--settle`, default 180 when the target's last deploy began less than 180 s ago, else 0); `--json` `data[0]`: `failed`, `settled` (entity ids), `pending`, `wait_running_s`, `settled_after_s` | STABLE |
| `check-target` ([SPEC-055](../.ai/specs/SPEC-055-2026-11-22-target-state-in-plan.md)), also printed by `init --target`: `normalised url <from> -> <to>`, `ok api\|ssh\|config\|docker`, `skip ssh local-docker`, `ok haos <version>` (`ssh-haos` only, SPEC-098; `docker` is then checked before `config`), `sudoers <user> ALL=(root) NOPASSWD: <path>`, `docker: <value for the docker field>` | STABLE |
| The `--json` document (`schemas/report.schema.json`): `lines` (each a list of strings, the first its kind), `data` (a list of objects; `discover`: one object), `result` (`ok`, `FAIL`), `reason` (only with `FAIL`); a command may add top-level keys (`recommend`: `scan`) | STABLE; new keys ADDITIVE-ONLY |
| `deploy production --apply` asks for the word `production`; a non-interactive run needs `--confirm <plan hash>`; with `dev-render` lines it refuses unless `--allow-dirty --confirm <plan hash>` (the word is not enough); `deploy --plan` prints `warning target runs a dev render: <n> files (deploy <id>)` while the target runs one | STABLE |
| `domosenso.yaml` (`schemas/home.schema.json`): `catalog`, `config_dir`, `esphome_dir`, `targets` (`kind` `local-docker` / `ssh-docker` / `ssh-haos`, which takes `host`, `url` and `token_file` only, [SPEC-098](../.ai/specs/SPEC-098-2026-12-23-haos-target.md)), `components`, `local`, `resources`, `unmanaged_on_target`, `kiosk_users`, `custom_integrations`, `home_inputs` (the path of the shared home inputs, `schemas/home-inputs.schema.json`), `id` (optional slug naming the private folder, [SPEC-035](../.ai/specs/SPEC-035-2026-11-05-home-private-folder.md)), `recorder` (`purge_keep_days`, `commit_interval`, `rules`, [SPEC-071](../.ai/specs/SPEC-071-2026-12-07-recorder-policy-and-traffic.md)) | STABLE; new optional keys ADDITIVE-ONLY |
| A home's `<config_dir>/domosenso_discovery.yaml`, read by the Ramka's About page discovery: `rules` (`when`, `match`, `also`) and `declared_links` (`device`, `via`) ([SPEC-023](../.ai/specs/SPEC-023-2026-10-30-component-inventory-and-ramka-about.md) Amendment 1) | STABLE; new keys ADDITIVE-ONLY |
| `domosenso.lock` (`schemas/lock.schema.json`): per component `version`, `tag`, `commit`, `files` (`sha256`, `from`, `layer`), `resources`, `released` (optional, the tag commit's date `YYYY-MM-DD`; SPEC-023), `home_inputs` (optional, for a component that uses them: the sha256 of the home inputs it was rendered from) | STABLE; new optional keys ADDITIVE-ONLY |
| The inventory `<config_dir>/packages/domosenso.yaml`, written by `add`, `adopt`, `render` and `update` from the lock and `.domosenso/dev-render.json` (first line `# Rendered by Domosenso from domosenso.lock — do not edit`; a `write`, `same` or `remove` line), carried by `deploy` (a stale one fails `inventory out of date`), `managed` / `managed-modified` in `status`; it defines `sensor.domosenso_components`: state the number of components, attributes `component: domosenso` and `components` (`id`, `version`, `tag`, `commit`, `released`, `dev`) ([SPEC-023](../.ai/specs/SPEC-023-2026-10-30-component-inventory-and-ramka-about.md)) | STABLE; new keys in an item ADDITIVE-ONLY |
| The recorder policy ([SPEC-071](../.ai/specs/SPEC-071-2026-12-07-recorder-policy-and-traffic.md)): rule files (`schemas/recorder-rules.schema.json`: `exclude` with `entity_globs`, `entities`, `domains`, `event_types`; `keep`; `unrecorded_ok`; `include` refused; a path outside the git work tree refused); the package `<config_dir>/packages/domosenso_recorder.yaml` (first line `# Rendered by Domosenso from domosenso.yaml (recorder) — do not edit`), written by `add`, `adopt`, `render` and `update` (`dup <pattern> <source> (<first source>)`, then `write`, `same` or `remove`), carried by `deploy` as `managed` (a stale one fails `recorder package out of date: run domosenso render`); a `recorder:` block in a non-managed file under `config_dir` fails render | STABLE |
| Lines of `recorder check`: `rule <pattern> <n> entities <source>`, `unused <pattern> <source>`, `FAIL kept <entity> by <pattern>`, `FAIL read <entity> by <pattern> (<readers>)`, then `ok` or `FAIL <n> failed`. Lines of `traffic`: `total <rate>/s <n> entities` (every `state_changed` over the sample), `entity <id> <rate>/s <recorded\|excluded> readers=<n> <advice or ->` (advice `keep`, `exclude from history <family>`, `limit at source on <device>`), `family <pattern> <entities> <rate>/s <recorded\|excluded\|mixed\|->` (`-`: outside a home, no member listed), `device <name> <integration> <rate>/s`, `recorder backlog <start> -> <end> (<per second>/s) recording=<true\|false>`, `backup <iso time> <size> <name>`, `backup in progress <state>`, `backups 24h <n> <total size>`, `consumers live unchecked (search not loaded)`, `home none (policy and file readers skipped)`. Both take `--from-ha` with `--token-file` or `--refresh-token-file` (`client_id`, `refresh_token`; exchanged at `/auth/token`, held in memory) | STABLE |
| `domosenso/equivalence.yaml` (`schemas/equivalence.schema.json`): explained differences between two snapshots, `after_restart: unknown` | STABLE; new optional keys ADDITIVE-ONLY |
| `domosenso/silent.yaml` (`schemas/silent.schema.json`): entry kinds `loaded_on`, `triggered_within`, `entity_fresh` | STABLE; new entry kinds ADDITIVE-ONLY |
| `schemas/floorplan.schema.json`, `schema: 1` ([SPEC-028](../.ai/specs/SPEC-028-2026-11-01-floorplan.md)): `floors` (`floor_id`, `rooms` with `area_id` and `polygon` in metres, `points` with `device_id` or `entity_id`, `x`, `y`, `placed`, optional `category`: a placeable category id overriding what `categories/` give the point, optional `also` on a device point: other device ids that are the same hardware, keys of that point; optional `mac` on a point: the router client with that MAC, six hex pairs with `:` or `-`, once in the document, [SPEC-047](../.ai/specs/SPEC-047-2026-11-11-floorplan-network-traffic.md); optional `open_spaces` on a floor: groups of two or more `area_id`s of its rooms open to each other without doors, an area in one group at most, Amendment 7; optional `speakers` (a list of `{x, y}`) and `ceiling` (metres, > 0) on a floor and optional `z` (metres, > 0, the height above the floor) on a point: the sound maps' room and the sensors' heights, Amendment 8; optional `openings` on a floor: doors, windows, doorways and fixed glass with `rooms`, `at`, optional `kind`, `width`, `state`, `entity`, and on a door `sliding`, `hinge`, `opens`, Amendment 9, and optional `material` on a door, window or fixed glass; optional `height`, `slab`, `walls` (`at`, `material`) and `access_points` (`device_id` or `entity_id`, `bands`, `tx`, `mount`) on a floor; optional top-level `wifi` with `defaults` (`interior`, `exterior`), `outdoor` (area ids of outdoor rooms, SPEC-044 Amendment 1), `steering_dbm` (−90 to −55, SPEC-044 Amendment 4) and `samples`, [SPEC-044](../.ai/specs/SPEC-044-2026-11-10-wifi-coverage.md); a sample's `source` is `survey`, `manual` or `phone`, and only a `phone` sample carries `phone`, `method` (`shortcut`, `companion`), `spread` and `scans` (1 to 20, each with `t` and optional `ssid`, `bssid`, `mac`, `standard`, `dbm`, `noise`, `channel`, `rx`, `tx`, `mhz`), [SPEC-045](../.ai/specs/SPEC-045-2026-11-11-pocket-wifi-survey.md)) and, only in the home repository's file, `source` (`image`, `metres_per_px`, `rotation_deg`, `offset_px`); the `floorplan` storage dashboard (url path `floorplan`, one view, one `custom:floorplan-card` whose `plan` is the document without `source`); a reader refuses an unknown major | STABLE; a breaking change bumps `schema`; new optional keys ADDITIVE-ONLY |
| Snapshot file (`schemas/snapshot.schema.json`), default `.domosenso/snap/<target>.json`: `entities`, `automations`, `scripts`, `helpers`, `dashboards`, `resources`, `config_entries`, `errors`, `profiles` | STABLE; new parts ADDITIVE-ONLY |
| Home repository layout: `domosenso.yaml`, `domosenso.lock`, `domosenso/<id>.inputs.yaml`, `domosenso/equivalence.yaml`, `domosenso/silent.yaml`, `domosenso/floorplan.json`, `domosenso/floorplan/<floor>.<ext>` (the traced drawing; it stays in the repository and never goes to Home Assistant); `.domosenso/` is not committed | STABLE; new files ADDITIVE-ONLY |
| A home's private folder `<config home>/domosenso/homes/<id>/`, `<config home>` = `$XDG_CONFIG_HOME` when absolute, else `~/.config`: files laid out as in the home repository, linked into it by `private link`, folders 700, files 600, never inside a git repository; nothing linked under `config_dir` ([SPEC-035](../.ai/specs/SPEC-035-2026-11-05-home-private-folder.md)) | STABLE; new files ADDITIVE-ONLY |
| `.domosenso/dev-render.json` ([SPEC-019](../.ai/specs/SPEC-019-2026-10-29-deploy-allow-dirty.md) B): what a `--catalog-dev` render or add wrote, per component (`version`, `commit`, `files` with `sha256` and `layer`, `resources`, and `catalog`, the working tree it was rendered from, where `deploy --plan` reads the input types, SPEC-055); `deploy` carries it on every target; a file whose sha256 equals its entry is the component's own, so a second dev render and a render, `add` or `update` from the tag replace it without `--force` (one edited since is `hand-edited`), and the tag removes the component's entry | not a contract: written by `render --catalog-dev` / `add --catalog-dev`, read by `deploy` |
| Per-target deploy record `<config>/.domosenso/deployed.json` and backups `.domosenso/predeploy-<timestamp>/` | not a contract: read through `rollback`, never by hand |
| Home repository template `examples/home-template/AGENTS.md` | free: text a home copies once and then owns |

## Deprecation protocol

For a breaking change to a STABLE surface:

1. **Spec first**, saying what breaks, who is affected and the bridge.
2. **A bridge for one version.** The old name keeps working next to the new one for the next
   minor version:
   - a renamed entity → a template alias entity under the old id that mirrors the new one;
   - a renamed option value → automations and cards accept both, the helper offers the new one;
   - a renamed card config key or input → the old key is read as the new one and a warning is
     logged;
   - a renamed translation key → both keys, the old one marked deprecated.
3. **Notes.** An entry in the component's `UPGRADE.md` (what changed, what a home must do, in
   order) and a line in [UPGRADE_NOTES.md](UPGRADE_NOTES.md).
4. **Removal** of the bridge in the version after, with its own note.

A FROZEN surface does not change inside a major version. Until a component's first release to a
home other than its author's, a breaking change may skip the bridge if the upgrade note says so;
the stage 1 renames were made this way.


### Future assistant sources (SPEC-032, development)

The Frame bridge may resolve an explicitly granted, versioned future-subject scope against existing
SPEC-029 bundles. This does not change bundle schema 1, entity IDs or component `assistant`
manifests. Component input updates continue to render private bindings through the normal deployment
lifecycle. A scope captures component, subject kind, read capability revisions and fact roles;
it never authorizes arbitrary newly introduced capabilities or actions. Existing exact selections
remain valid. The integration owns its storage migration, exclusions and source-editor API.
## SPEC-031 — optional shared timer commands (development)

Existing assistant v1 `operation: read` remains read-only. New `assistant_actions` manifest metadata
compiles to private managed `domosenso/assistant-actions/<component>.yaml` with schema1, identity,
translations, typed definitions and bindings. SPEC-031 supports fixed timers.start/pause/resume/cancel commands,
revision1, timer-action.v1/timer-result.v1 are supported. Installation is not a write grant.
The bridge additionally requires selected mappings, explicit enablement, valid device proof and
current HA READ+CONTROL permissions. Old clients/bridges never get a generic service fallback.

Read metadata adds `timers.status` (timer-query.v1/timer-status.v1) and `ramka.current_time`
(time-query.v1/time.v1). Only the latter can declare `runtime_source: ha_clock`; no executable
source/template is allowed. Runtime capabilities and their translations are emitted separately under
`domosenso/assistant-runtime/<component>.yaml`, with the same bounded profile envelope and provenance
checks. Older bridges ignore this directory. Existing `domosenso/assistant/` definitions, text and
bindings retain their previous shape and routes, including Ramka reads. A compatible bridge is
needed only to enable the new runtime and command capabilities. Stable timer entities are timer.<prefix>_<id>, with standard
HA states/attributes. Idle does not imply completion. See SPEC-031 for write replay/conflict and
alarm semantics; no global CAS guarantee against direct HA actions is made.

## SPEC-033 — optional room control metadata (development)

`assistant_actions` schema 1 is extended additively using a closed control branch alongside
the unchanged timer branch. The compiler APIs remain `load_actions(component_dir, manifest,
*, strict_translations=False)` and `compile_actions(component_dir, manifest, rendered_bindings,
version, sha, dirty)`. The existing profile envelope, private destination and ownership stay
unchanged. Fixed revision-1 actions: lights.turn_on/off and awnings.extend/retract/stop;
operation write, control-action.v1/control-result.v1, effect equal to the ID suffix,
empty parameters and confirmation none. Required/optional facts name declared source roles.
Bindings retain read subject/source identity. Light action subjects may additionally carry
optional group: {entity}, copied from existing rooms[].group and validated against a
declared upstream light source. The light target remains fields.light.entity; runtime
membership/grant snapshots must reject unknown membership and invalidate scope growth.
This relation does not enter read bundles or change HA package behavior.
Bindings may carry an awning wind guard with wind,
last_heard entity references and positive finite max_age_seconds from existing silence policy.
No instance inputs or default controls/grants change. See [ASSISTANT.md](ASSISTANT.md)
for exact fields, fixture paths, bridge safety requirements and upgrade/downgrade order.

Legacy schema-1 read serialization and timer output/parameter/operation semantics remain
unchanged and supported for at least one minor version. Unsupported optional sidecars are
ignored. A timer-only loader must not interpret new control sidecars as timers. New controls
require separately negotiated bridge/client support and explicit current write grants;
component installation, read exposure and future read scopes authorize no writes.
The canonical assistant-actions-bindings.yaml.j2 template is reserved metadata even when its
optional declaration is absent; it is never an HA package or a recommendation install signal.
Website impact: deferred until the component and compatible bridge/client releases are public.

### Audio-sensor board adapters (SPEC-051, 0.5.0 unreleased)

`esphome/audio-sensor.yaml` permanently retains the Atom entry point. The additive PDM entry
`esphome/audio-sensor-pdm.yaml` reports `domosenso.audio-sensor-pdm`; optional
`esphome/audio-sensor-oled.yaml` adds only a local display. Shared measurement/FFT/HA contracts
are unchanged. `sensors[].board` defaults to `m5stack-atom-echos3r`; `esp32-s3-im73d122` and boolean
`oled` are additive inputs. Null remains absent. Unsupported board/feature combinations fail
rendering. The default factory remains Atom and PDM has a separate explicit factory file.
Owner-managed thin files are never overwritten to implement a board selection change.

### Audio-sensor boards per area (SPEC-080, 0.6.0)

`sensors[].label` (default: the area) is additive. `input_select.audio_sensor_music_source`'s
options and `sensor.music_source`'s state are the boards' labels; for a home without labels they
equal the areas, as before. New attributes: `sensor.music_source.area`,
`sensor.<id_prefix>_spl_offset.label`. Labels are unique; areas need not be.

### Audio-sensor sound map switches and per-band calibration (SPEC-080 Amendment 1, SPEC-082 1b, 0.7.0)

Additive. Per board: `input_boolean.<id_prefix>_sound_map_left_out` and
`input_text.<id_prefix>_band_offsets`; `sensor.<id_prefix>_spl_offset` gains the attributes
`spectrum` (the board's spectrum entity id), `left_out` and `band_offsets` (31 numbers, zeros while
the helper is empty); `sensor.music_spl_offset` gains `band_offsets`. Always rendered:
`input_boolean.audio_sensor_map_watching`. The firmware is unchanged.

### Live frames from the audio-sensor boards (SPEC-084, SPEC-082 Amendment 3; audio-sensor 0.8.0)

The frames a board sends by ESP-NOW with `sensors[].live_gateway` set, read by the live-sound
gateway, relay and browser client. Little endian; a reader ignores an unknown version or type and
takes the length it knows of a payload (bytes past it are fields it does not know).
`tests/fixtures/live_frame/vectors*.json` are worked examples.

| surface | level |
|---|---|
| Frame header, version 1 (19 bytes: `D`,`S`, version, type, flags (bit 0 clock valid, bit 1 calibrated offsets applied, 0 in v1), seq u16 per board and type, grid i64 in steps of 1 024 samples at 48 kHz from TSF 0 (−1 without a clock), send_tsf u32) and the type numbers 1–4 ([SPEC-084](../.ai/specs/SPEC-084-2026-12-13-live-sound.md) §1) | ADDITIVE-ONLY: a new type or flag bit is additive; anything else is version 2 |
| Type 1 payload: 31 band bytes (dBFS × −2, 255 = below −127 dBFS) and 16 onset bytes (4 blocks × 4 bands, block-major, flux × 8) (SPEC-084 §1) | ADDITIVE-ONLY: new fields at the end |
| Type 2 payload (bass): `window_tsf_us` u64, `ref_dbfs` i8, `bins` u8, `mag[bins]` u8 (0.5 dB steps below the reference, 0 = at it, 255 = 127.5 dB or more below), `phase[bins]` i8 (× 256 / 2π: the periodic-Hann DFT phase referred to `window_tsf_us`, the grid instant the window starts on, the FIR's delay removed); bin k = k × 6000/4096 Hz (SPEC-082 Amendment 3) | ADDITIVE-ONLY: new fields at the end; a reader takes `bins` from the payload |
| Type 3 payload (decay): `kind` u8 (0 octave; 1 type-2 bin, reserved: no board sends it), `index` u8, `start_tsf_us` u64, `edt_ms` u16, `t20_ms` u16 (0 = absent), `r2` u8 (× 255), `range_db` u8 (SPEC-082 Amendment 3) | ADDITIVE-ONLY: new fields at the end; a new `kind` is additive |
| Type 4 payload (levels): 9 × i16 dB × 10 (`laeq`, `lceq`, `lcpeak`, `crest`, `loudness`, `l90`, `hum50`, `hum100`, `hum150`; dB SPL for levels, dB above neighbours for hum; −32768 = no value), `clips` u16, `spl_offset` i16 dB × 10 (SPEC-082 Amendment 3) | ADDITIVE-ONLY: new fields at the end |
| Derived types 16–31 ([SPEC-085](../.ai/specs/SPEC-085-2026-12-14-live-sound-analysis-tempo.md) §2): frames a host analysis publishes on the relay's `/publish` (loopback peers only; 6-byte source id, then a v1 frame), never a board's; the analysis' source id `02:44:53:41:00:00` | ADDITIVE-ONLY: a new derived type is additive |
| Type 16 payload (rhythm, 24 B): `bpm_x100` u16, `confidence` u8, `state` u8 (0 none, 1 searching, 2 locked, 3 held), `next_beat_tsf_us` u64, `period_us` u32, `beat_index` u32, `board_index` u8, 3 reserved (SPEC-085 §3) | ADDITIVE-ONLY: new fields at the end |
| live-sound analysis `/analysis` JSON: `{"tempo": {component, bpm, confidence, state, board, age_ms}}` (SPEC-085 §1) | ADDITIVE-ONLY: new keys and new modules' objects |
| The relay client's `openLiveFeed` API, with `rhythm()` (SPEC-084 §5, SPEC-085 §6) | ADDITIVE-ONLY |
| The live-sound gateway's USB record: `A5 5A`, len u16 (8 + 6 + 1 + payload), rx_tsf u64 (µs), source MAC 6, rssi i8, the frame, CRC-16/CCITT-FALSE u16 over len to the end of the payload, low byte first ([SPEC-084](../.ai/specs/SPEC-084-2026-12-13-live-sound.md) §3; `tests/fixtures/live_gateway/records.json`) | ADDITIVE-ONLY: the payload follows the frame's rules; a change to the record's own fields is a new sync word |

The audio-sensor entities that come with them (`Spectrum fine`, `Reverberation`, `Reverberation
bands`, `C peak`, `Crest`, `Loudness`, `Background`, `Hum`, `Clipping`, `Live frames sent`) are
declared in its manifest's `upstream` list (additive-only, stable once released).
