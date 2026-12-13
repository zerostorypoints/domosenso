# Upgrade notes

Newest first. One entry per change to a surface in [COMPATIBILITY.md](COMPATIBILITY.md) that a home
has to act on; the steps are in the component's own `UPGRADE.md`.

## The classic Ramka reads the notices hub (SPEC-083, development)

Three versions go together: ramka 0.42.0, notices 0.2.0 and weather 0.5.0. Update notices and weather
before ramka or in the same `update`.

- **ramka 0.42.0.** The classic dashboard gains `custom:notices-card` (a new Lovelace resource), which
  draws the hub's notices in five places: a pill in the right half of the ambient screens' top zone (in
  the severity colour of what it shows), a button on the controls, a
  notice centre, a banner for attention `interrupt` and a full screen with sound for attention
  `alarm`. The package gains `script.<prefix>_notice_open`, `sensor.<prefix>_notice_demand` and the
  automation `<prefix>_notice_wake`, which lights a dark screen for a new `interrupt` or `alarm` notice
  (from `none` only when `none` had lasted 10 s, so not at a template reload) and sleeps it again after `off_delay_s` when nobody comes (a radar that is
  `unavailable` or `unknown` counts as nobody), the controls are not up and the notice is not an
  `alarm`; when someone taps the woken screen into the controls, or the automations reload during that
  wait, the screen stays lit until the radar next reads `off` for `off_delay_s`. On the classic Ramka an `alarm` keeps the screen lit, also
  through an outage of the hub with no time limit (until the hub returns, a restart or a template reload,
  also after Acknowledge on that screen), and a Home Assistant start wakes the screen for one
  (`<prefix>_presence_off`, `<prefix>_reconcile_after_start`). The two weather cards get
  the keys `notices` and `notices_strings`: while `weather` produces notices for the hub the weather
  banner draws nothing, the warnings button is hidden, the warnings list opens from a weather notice's
  Details in the centre, and `input_select.<prefix>_weather_banner` has no effect; without `weather`
  notices the weather banner stays in the left half of the top zone, after the zone's title (hidden while
  the notice banner shows). A home whose `corner-taps-card` sets the optional `right` has that top-right target over the
  pill's right end. Several notices that are all `info` read "N notices" under the info icon. The
  ambient screens get a 48 px top zone (`corner-taps-card`'s new `zone`, `--ramka-zone-h` on the document
  root): a quiet title on the left (the date on Climate, the room on Air, "Plants · 2 / 3 · to tend: 1" on
  Plants), the pill or the weather banner, nothing of the page's own. Each ambient screen's flexible card
  is 48 px shorter (on Climate the rooms and the two charts 24 px each) and the screens no longer run
  24 px past the bottom; the calendar, the controls and the
  preview are as before. A home's own card in the ambient sections can subtract
  `var(--ramka-zone-h, 0px)` from its height. In the music view's header the page name follows the
  product name in the zone's left half, level with the pill; without the zone it keeps left of the pill
  (`--ramka-notice-pill-w`). Dismiss counts as
  a strike at the hub: after three (the hub's `strikes`) a kind is `silent` and its notices stand only in
  the centre's Quiet part, until `script.domosenso_notice_set_policy` is called for the kind.
- **notices 0.2.0.** A new response, `restore` (Show again), undoes a notice's `dismiss` and `snooze`;
  strikes stay as counted. `sensor.domosenso_notices` gains the attribute `responses`. Each counted
  `acknowledge` lowers a notice one level: an acknowledged `alarm` becomes the banner, a second
  acknowledgement the pill. With a hub of 0.1.0 the Ramka offers no Show again and an acknowledged alarm
  becomes the pill. A producer's notice whose `id` the receipts would refuse is dropped as `malformed`, so no surface
  offers buttons whose answers are lost.
- **weather 0.5.0.** `weather.warning` moves to revision 2 with ceiling `interrupt`: a red warning is a
  banner on the classic Ramka and lights a dark screen for `off_delay_s` when nobody is there. A home
  lowers it with the hub's quiet hours or `script.domosenso_notice_set_policy` (`kind: weather.warning`,
  `attention: glance`).
- **Sound has a browser's limits.** Nothing plays before the first touch after a page load (a deploy or
  reload leaves the screen silent until touched, and the full screen says so), nor in a hidden page.
  The page has one sound: after Home Assistant rebuilds the dashboard on a page already touched, the
  new card plays at once. Check
  sound and wake on the device.
- **Known gaps.** The Ramka's own three kinds (charger, open contact, rinse aid) are produced only with
  the `ng` input: a home with only the classic Ramka gets none of them from the hub. The classic Ramka
  sends no `presented` receipts, so the hub's daily cap does not count its banners. With the strings
  file of the user's language missing, the card draws nothing while the package still wakes the screen.

A home without the `notices` component sees none of the notice surfaces: the card draws nothing, the
weather cards are as before (but for the weather banner's place in the top zone) and
`sensor.<prefix>_notice_demand` stays `none`. Every home's ambient screens change in ramka 0.42.0: the
48 px top zone with its title, each flexible card 48 px shorter (on Climate the rooms and the charts
24 px each). The steps:
[components/ramka/UPGRADE.md](../components/ramka/UPGRADE.md),
[components/notices/UPGRADE.md](../components/notices/UPGRADE.md),
[components/weather/UPGRADE.md](../components/weather/UPGRADE.md).

## 2026-12-12: the minimum Home Assistant version is enforced (SPEC-081)

No component changes. What a home notices in the `domosenso` command:

- **`deploy --apply` refuses a Home Assistant that is too old.** `deploy --plan` prints
  `requires-ha <id> <version> target <version>` for a component that needs a newer Home Assistant than
  the target's, and `--apply` ends `FAIL Home Assistant too old: <id>` before anything is copied when
  it would write that component. Update Home Assistant, or restore `domosenso.lock` and the
  component's files from git. A component that is already there and stays as it is only prints the line.
- **An invalid option in a component's file stops the deploy.** Home Assistant writes it only to the
  log and leaves the entity out; the deploy used to say `check_config 0 errors`. It now ends
  `FAIL check_config: <n> errors` and puts the backup back. The same in one of the home's own files
  prints `warning [log] Invalid config for ...` and stops nothing.
- `add`, `update` and `status` print `requires-ha`. They do not ask Home Assistant.

Update the `domosenso` command before the components: an older one does none of this.

## Ramka NG reads the notices hub (SPEC-078, development)

ramka 0.41.0 raises the Ramka's own three notices (`sensor.ramka_notices`: the tablet's charger, a
contact open past its limit, the dishwasher's rinse aid) and Ramka NG reads the hub.

- **With the hub** the pill, the rail dots and the attention list show the hub's notices; the list is
  the notice centre (active, quiet, hidden), where a condition offers Later (15 minutes) and Dismiss.
  Dismiss counts as a strike at the hub (Later does not): after the hub's `strikes` (default 3) the
  kind is quiet for good, with no pill and no rail dot, listed in the Quiet part and under the bell,
  until `script.domosenso_notice_set_policy` is called for the kind. While the hub's strings hold no
  entry for `climate-air`, `plants`, `weather` or `ramka`, that component's legacy attention items stay
  beside the hub's notices.
- **The producers judge their owners' lists.** A room the Ramka's `air` list watches but whose home
  room gives no `air.co2`, or a plant the Ramka lists but the plants component has no `min_moisture`
  for, raises nothing once its owner's producer is present. Check both lists when adding the hub.
- **Without the hub** Ramka NG is as before, except that the weather item opens the `warnings` sheet,
  the plant item has the leaf icon, an item whose page is not available on that screen has no Show
  button (alone in the pill it opens the list), and the list's buttons are 44 px tall.

`sensor.<prefix>_attention` is unchanged. The steps: [components/ramka/UPGRADE.md](../components/ramka/UPGRADE.md).

## First producers of notices (SPEC-078, development)

climate-air 0.4.0, plants 0.7.0 and weather 0.4.0 each gain one sensor that carries the notices the
component raises from its own readings and limits:

- `sensor.climate_air_notices`: `climate-air.co2_high` per room whose CO2 is above
  `input_number.climate_air_co2_poor`.
- `sensor.plants_notices`: `plants.dry` per plant in soil whose moisture is below its `min_moisture`.
- `sensor.weather_notices`: `weather.wind` while the wind level is `strong` or `gale`, and
  `weather.warning` for an official warning when the home has the `warnings` input. Both stay 15
  minutes after their cause ends; a rise in level starts the notice anew, so one dismissed at the hub
  comes back higher.

No existing entity, helper, notification or automation changes. A home without the `notices`
component has three more sensors and nothing else; with it, `sensor.domosenso_notices` lists these
notices. The CO2 notice uses climate-air's limit, not the Ramka's `input_number.<prefix>_air_co2_high`:
a home that set the two apart sees the notice and the Ramka's attention entry at different readings.
With ramka 0.41.0 and the hub, the Ramka's pill shows the notice, at climate-air's limit. A home has
nothing to do beyond `update`.

## Notices hub (SPEC-077, development)

A new component, `notices`, which a home adds with `domosenso add notices`: `sensor.domosenso_notices`,
the receipts and policy sensors, the policy helpers, `script.domosenso_notice_respond` and
`script.domosenso_notice_set_policy`. Nothing
produces notices until the first producers are released, so the hub shows an empty list. For a home
that has a component with notices, `render` now writes `domosenso/notices/`,
`packages/domosenso_notice_kinds.yaml` and `www/domosenso/notices/`. No existing entity changes.

## Home notices contract (SPEC-076, development)

The catalog gains optional manifest surfaces: a `notices` entry pointing at `notices.yaml`, and
`quantity` and `subject` on entries of `provides.entities` and `consumes`, plus a `quantities/`
vocabulary. Nothing emits or shows a notice yet; the hub and the first producers come in later
releases. climate-air 0.3.2 only annotates its entities. A home has nothing to do beyond `update`.

## 2026-12-10: the target's state in the plan, a verify that waits (SPEC-055)

No component changes. What a home notices in the `domosenso` command:

- **`deploy --apply` refuses a missing required input.** `deploy --plan` now prints
  `missing-entity <input path> <entity id>` and `missing-action <input path> <action>` for an input
  that names what the target's Home Assistant does not have, with `did-you-mean <id>` when one id
  there has the same ending. A required one stops `--apply` with `FAIL missing entities: <n>` before
  anything is copied, where the deploy used to go through and the feature failed after the restart.
  Correct the inputs file, render, plan again. An optional input only prints the line.
- **The first `verify` after a deploy can take up to 180 s longer.** It reads nothing until Home
  Assistant reports `RUNNING` and gives an entity that is `unknown` or `unavailable` a settle window
  (`--settle <seconds>`; by default 180 when the last deploy began less than 180 s ago, else 0).
  `--settle 0` is the behaviour from before; `--no-wait` prints `pending` lines and ends
  `FAIL <n> pending`. Remove wait loops written around `verify`.
- **`rollback` waits for `RUNNING` too**, as `deploy` does: it fails with `Home Assistant did not
  reach RUNNING within 180 s` where it used to pass on an answer from `/api/`.
- Additive: `domosenso check-target <target>` tests a target read-only, `init --target ...` writes a
  first target and tests it, and `schemas/report.schema.json` describes the `--json` document. A
  `normalised url <from> -> <to>` line means: write the second value as `url:`.

## 2026-12-07: ramka 0.37.0, a pause holds the view

Deprecation (SPEC-026, amendment of 2026-12-07): `script.<prefix>_paused_views` does nothing and goes
in 0.38.0; its automation is removed. A pause no longer turns the plant pages, photos or air rooms.
The steps: [components/ramka/UPGRADE.md](../components/ramka/UPGRADE.md).

## 2026-12-06: ramka 0.33.0, energy and cost of metered devices

Additive (SPEC-066): the home inputs gain `energy` (`price`, `loads`), which the Ramka passes to its
power and status cards. The meters are the ones in Home Assistant's Energy preferences (Individual
devices); `home.energy.price` points at a tariff entity, `loads` declare devices on a shared meter. A
home without `energy` sees energy where a meter is in Energy preferences, and no cost. Hand-made cost
sensors and their cards can then be retired. The steps:
[components/ramka/UPGRADE.md](../components/ramka/UPGRADE.md).

## 2026-12-03: ramka 0.27.0, the Folder sensor moves to the UI

Home Assistant 2026.11 imports the `platform: folder` sensor into a UI config entry and stops reading
the YAML in 2027.5.0, so the Ramka no longer renders it. A home that set `photo_dir` keeps the imported
entry; a new home adds the Folder integration in the UI (path = `photo_dir`, filter `*/*.jp*g`). The
steps: [components/ramka/UPGRADE.md](../components/ramka/UPGRADE.md).

## Unreleased: awnings 0.5.0, an ESPHome radio node

The awnings' radio node can run ESPHome firmware built from the component's packages instead of
ESPSomfy-RTS (SPEC-058); it serves the same MQTT topics, so the covers, the wind sensor and the
automations stay as they are, and the frame bridge is no longer needed. A home on ESPSomfy-RTS changes
nothing: with the default `firmware: espsomfy-rts` the rendered package is unchanged. Switching is a
flash and a set of rolling codes; the steps and the way back are in the
[awnings upgrade steps](../components/awnings/UPGRADE.md). `tools/esphome-check.sh` now takes each
component's ESPHome version from its manifest's `tested.esphome` (awnings: 2026.11.0).

## Unreleased: audio-sensor 0.5.0 adds a PDM assembly

Optional `sensors[].board` selects Atom (default) or `esp32-s3-im73d122`; `oled` adds the PDM-only
display. PDM rejects explicit gain and strip settings. Existing Atom package path, identity,
measurements and controls stay compatible. The PDM project identity is additive. Thin device
files remain owner-managed and require explicit edits for hardware changes. See
[audio-sensor upgrade steps](../components/audio-sensor/UPGRADE.md) and the
[assembly guide](../devices/esp32-s3-im73d122.md). Shared FFT hardware acceptance remains pending.

## Unreleased: a room's `lights` may list several, with names

A room's `lights` in `home.inputs.yaml` takes one entity (a group, its members read at run time), as
before, or a list of lights or groups, each an entity id or `{entity, name}` (one name, or one per
language), as the Ramka labels its lights. Pocket counts and switches each one; the Ramka takes the
names as its lights' labels when its own `lights` list is left out. Nothing changes for a home that
names one.

## Unreleased: home inputs list a room's covers, contacts and locks (optional)

A room in `home.inputs.yaml` may list `covers`, `contacts` and `locks`: each an entity id, or
`{entity, name}` with the name as one string or one per language. Pocket shows them first in that
room, in the listed order and under that name, and the Ramka takes them when its own lists are left
out; the room's other ones are still found by HA area. Nothing changes for a home that lists none.

## Unreleased: the lock records the home inputs each consumer was rendered from

For a component that uses the home inputs (`uses_home`), `domosenso.lock`, and the dev render
inventory, record `home_inputs`: the sha256 of the inputs' content as rendered (canonical JSON, so a
comment or the YAML style is no change).
- `status` prints `stale <id> (home inputs changed)` for a consumer rendered from other inputs and
  ends `FAIL <n> stale render(s)`.
- `deploy --plan` and `--apply` refuse with `FAIL stale render: <id>… (home inputs changed; render
  it)`.
- `render` records the current digest.

A lock written before records nothing and is not judged until its next render. What a home does:
run `domosenso render` once, which also records the digest.

## Unreleased: home inputs name HA areas; room id `outside` reserved

A room may name its Home Assistant area (`area:`, default the room's id), and so may the `outside`
block. The room id `outside` is reserved for the Outside pseudo-area: `render` (and every command
that loads the home inputs) fails with `home-inputs: rooms: id outside is reserved ...`.
Home action: rename a room with id `outside`, if any; name `area` where a room's id is not its
area's id.

## Unreleased: shared home inputs (`home_inputs`, `uses_home`)

`domosenso.yaml` may name `home_inputs: <path>`, a file of the home's rooms (and `outside`,
`weather`) that several components share instead of each asking for them again. A component
manifest may declare `uses_home: true` (it needs the file) or `uses_home: "optional"`; only
such components read it. `render` validates the file and fails on a repeated room id; it does not
check the entities against a running Home Assistant, and the lock does not record the file.
Home action: none now; before rendering a component that declares `uses_home`, upgrade the tooling.

## Unreleased: canonical native metadata projection (SPEC-037)

No existing component opts in and no endpoint exposure changes. Upgrade framework tools
before rendering a future component that declares optional canonical `client` metadata.
The tools derive a private managed `domosenso/assistant-metadata/<id>.yaml`; existing
schema-1 files retain their strict shape. Alias-only changes do not alter legacy bytes
at identical provenance. A new generic measurement capability has no legacy bundle.

The private schema-2 canonical shape is distinct from the local historical prototype;
do not mix their files or claim a released Bridge minimum. Runtime negotiation/parity
and native activation require their own acceptance. No APK change, helper migration,
grant or device setup is performed by the compiler. Before downgrading tools, revert
to component tags without `client`, render and deploy sidecar removal, retaining the
compatible private configuration and the ordinary rollback checkpoint.

## Unreleased: lights/awnings 0.4.0 assistant action sidecars (SPEC-033)

Upgrade tooling before these component versions. Optional action metadata installs privately
under `domosenso/assistant-actions/`, tracked through the normal render/deploy/rollback lifecycle.
It enables no grants or HA actuation. Existing read bundles and timer semantics are unchanged.
Use a bridge negotiating SPEC-033 revision-1 actions and a protocol-1 control client; released
minimum versions are pending. Review exact write grants separately from read exposure.
Awning extension requires explicit wind/last-heard evidence with the existing silence policy;
retraction and supported STOP remain independent of a safe-wind assertion.
Before downgrading tooling, update components to preceding tags and deploy sidecar removal.
See [shared setup](ASSISTANT.md) and each component's `UPGRADE.md`.

## Unreleased: versioned card imports

`render` and `tools/domosenso_install.py` now write every installed card module with `?v=<hash>` on
its relative static imports, the hash of the whole version directory, and every card's resource
URL carries the same `?v=` (it was bare for a locked card and the card file's own hash for a dev
render). Before, a browser kept an imported `lib/` module or translation for the 31 days Home
Assistant caches `/local/` whenever a dev render, or a tag rendered after one, put new contents at
the same path: a new card ran with old imports. Home action: none beyond the next `render`; its
deploy shows one `resource update` per card. A page already open still needs one reload.

## Unreleased: component assistant contracts (SPEC-029)

No existing HA helper, dashboard setting or endpoint grant changes. New component definitions
compile into private managed assistant bundles. Upgrade the catalog tooling before rendering a
component with `assistant` metadata; older tooling would mistake the bindings template for an HA
package. Keep the previous tooling and tagged component versions together when reverting.

The compatible Frame bridge and app are separate installations. Until their supported schemas
intersect and the user explicitly shares sources with an endpoint, no new voice capabilities are
advertised. Calendar and presence require explicit exposure. See [setup and verification](ASSISTANT.md).

## 2026-10-29: ramka 0.4.0, the room's music on the now-playing view

New optional inputs `music_visual`, `music_visual_options` and `settings_defaults`, a new optional
`visual:` key of the now-playing card, and `input_select.<prefix>_music_visual`, which exists only
with the input. Live settings on a settings dashboard and page switches; the theme follows a helper
for every backend-selected browser. A home adds one `lovelace:` entry for the settings dashboard;
everything else is additive: the seed gives the new helpers their values and keeps a home's tuning
([components/ramka/UPGRADE.md](../components/ramka/UPGRADE.md)).

## 2026-10-29: deploy `--allow-dirty`

New optional flag `deploy production --apply --allow-dirty --confirm <hash>` for dev-rendered files
([SPEC-019](../.ai/specs/SPEC-019-2026-10-29-deploy-allow-dirty.md)). A `--catalog-dev` render now records
its files and resource URLs in `.domosenso/dev-render.json`, so `deploy` carries a new component or card
version complete; a render from the tag clears it. No home action.

## 2026-10-28: contributor checks and release verification

No home migration. Maintainers must release from a clean commit already included in main, with an
up-to-date `origin/main`. `tools/release.py --skip-checks` now requires successful GitHub required
checks for the exact commit rather than bypassing validation. `tools/check-all.sh --local` is a
partial developer check and never release evidence. See [team workflow](TEAM_WORKFLOW.md).

## 2026-10-27: ramka 0.3.0, an optional status page

New optional input `status_page`; `false` leaves the status page out of the dashboard and the
rotation. Additive: a home needs no action ([components/ramka/UPGRADE.md](../components/ramka/UPGRADE.md)).

## 2026-10-27: services, firmware and ESPHome device files as data

`artifacts.services` items are typed (`container`, `firmware`) and `artifacts.esphome` gains `devices`
and `secrets` ([SPEC-015](../.ai/specs/SPEC-015-2026-10-27-add-component-end-to-end.md)). `add` writes
the ESPHome device files and copies a container service's files into the home once; `status` prints
`service`, `firmware` and `esphome-secret` lines. `bermuda-presence` 0.2.1 and `awnings` 0.2.1 use
them. Additive: a home needs no action ([bermuda-presence](../components/bermuda-presence/UPGRADE.md),
[awnings](../components/awnings/UPGRADE.md)).

## 2026-12-12: lights 0.6.0 needs Home Assistant 2026.12

The room lights define their colour temperature in kelvin, with options Home Assistant has since
2026.12.0. A home on an older Home Assistant stays on lights 0.5.1; `domosenso update` does not check
`ha_min` ([components/lights/UPGRADE.md](../components/lights/UPGRADE.md)). The catalog's checks and
`examples/home-template` move from Home Assistant 2026.9.2 to 2026.12.2 with it.

## 2026-10-22: ramka 0.2.0, optional pages and a screen size

`climate`, `air`, `plants` and `photo_dir` become optional inputs, and a new optional input `screen` names the
tablet's CSS viewport; the renderer gains the global `fail(message)`. Additive: a home needs no
action ([components/ramka/UPGRADE.md](../components/ramka/UPGRADE.md)).

## 2026-10-21: the `domosenso` command and the home formats

New STABLE surfaces, no change to an existing one: the `domosenso` command lines and the output
lines agents parse, and the formats `domosenso.yaml`, `domosenso.lock`, `domosenso/equivalence.yaml`,
`domosenso/silent.yaml` and the snapshot file, each with a schema in `schemas/`
([COMPATIBILITY.md](COMPATIBILITY.md), "The `domosenso` command and a home repository").
`examples/home-template/AGENTS.md` is the `AGENTS.md` a home repository starts from. Homes need no
action; a home that renders by hand adopts the command with `domosenso adopt <id>@<version>`.

## 2026-10-21: stamp line names the tag

The first line of a rendered file changes from `# Rendered by Domosenso from <id>@<commit> — do not
edit` to `# Rendered by Domosenso from <id>/<version> (<commit>) — do not edit`, so it names the
tag the file was rendered from (`<commit>-dirty` inside the parentheses when the catalog had
uncommitted changes). The `domosenso` command reads both forms and writes the new one; the old tool
`tools/domosenso_render.py --stamp` still writes the old form. Homes need no action: the next
`domosenso render` rewrites the first line. The old form is read until the next minor version.

## 2026-10-21: remote package URL

The account in the remote package URL changes from `domosenso` to `zerostorypoints`, the account the
repository lives under: `github://domosenso/domosenso/components/<id>/<path>@<component>/<version>`
becomes `github://zerostorypoints/domosenso/components/<id>/<path>@<component>/<version>`, in device
files, `package_import_url` and blueprint `source_url`. The change comes before any home used the
URL, so no bridge is kept (the rule for components not yet used by another home, in
[COMPATIBILITY.md](COMPATIBILITY.md)). A device file that still uses the old form must be changed
to the new one.

## 2026-10-22: ramka 0.1.2

- **ramka 0.1.2** ([components/ramka/UPGRADE.md](../components/ramka/UPGRADE.md)): metadata only
  (`tested.homes`); nothing to do, a home may stay on 0.1.1.

## 2026-10-21: ramka 0.1.1

- **ramka 0.1.1** ([components/ramka/UPGRADE.md](../components/ramka/UPGRADE.md)): "Tomorrow" capitalised
  in en and de; the cards move to `www/domosenso/ramka/0.1.1/` and the twelve resource URLs change in
  place to `/local/domosenso/ramka/0.1.1/cards/<name>.js`.

## 2026-10-20: stage 1, the catalog

The first versions of the components, moved out of one home's configuration. No home ran a released
version before, so no bridge was kept: each rename below breaks a home that used the old name until
it follows the steps.

- **ramka 0.1.0** ([components/ramka/UPGRADE.md](../components/ramka/UPGRADE.md)):
  - helper option values are English: `input_select.<prefix>_mode` `kalendarz → calendar`;
    `input_select.<prefix>_ambient` `temperatury → climate`, `powietrze → air`, `rosliny → plants`,
    `zdjecia → photos` (`off`, `ambient`, `controls`, `status` unchanged);
  - the entity prefix is an input; entities renamed so that none names a player or a language
    (`binary_sensor.<prefix>_hegel_playing → binary_sensor.<prefix>_media_playing`,
    `input_text.ramka_zdjecie → input_text.<prefix>_photo`, `image.ramka → image.<prefix>_photo`,
    the shell commands `<prefix>_index` / `<prefix>_pick`);
  - package and dashboard are rendered from templates, one dashboard per language;
  - the cards install under `www/domosenso/ramka/0.1.0/` and each Lovelace resource's URL changes in
    place to `/local/domosenso/ramka/0.1.0/cards/<name>.js`;
  - restart Home Assistant rather than reloading the input_selects (a reload keeps a state that is
    no longer an option).
- **bermuda-presence 0.1.0** ([docs/pilot-bermuda-presence.md](pilot-bermuda-presence.md)): from the
  pilot. Device files pull the packages at the tag `bermuda-presence/0.1.0`; the room sensors and the
  offline alert are blueprint instances in the home's instance layer, with the entity ids
  `sensor.presence_<area slug>` and `automation.ble_proxy_offline` a home had before.
- **Every other component 0.1.0** (awnings, calendar, climate-air, lights, media, plants, weather):
  catalog entries describing what the Ramka reads; nothing for a home to change.

## Shared timers (SPEC-031, development)

A compatible Frame bridge enables timer commands and the new Ramka clock metadata. Runtime-clock
metadata is stored in `domosenso/assistant-runtime/`, which old bridges ignore; legacy Ramka read
metadata stays compatible. New command files are stored separately from read files and are never
packages or public assets.
Mappings/grants are opt-in; installing the free timer component does not authorize writes. The
native application update is independent. No existing HA profile, alarm, setting or helper is
silently migrated. See components/timers/README.md for Domosenso and vanilla setup.
