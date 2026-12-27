---
name: add-component
description: Use when a home already on Domosenso adds a catalog component or a device to an installed component, including a new sensor, control, player, or room binding that may change Ramka or Pocket.
---

# add-component

One component or device into one home (SPEC-015), in the order of "What runs where" in
`<catalog>/docs/getting-started.md`: inside Home Assistant, next to it on the Docker host, on the
owner's computer, on the devices. Work from the home repository; its `AGENTS.md` names the catalog,
the targets and the token file. Talk to the owner in their language.

## Rules

- The rules of `onboard-home` hold: reads are free; anything that writes to their Home Assistant,
  their Docker host or a device needs their go-ahead typed in this session, each time; the token
  never shows; nothing of the household goes into the catalog.
- **Their hands, not yours:** HACS and the Settings UI (adding an integration, a pairing, a
  discovery confirmation), every password (broker logins, Wi-Fi, the router), and every flash. You
  prepare the exact steps and commands and check the result.
- Commands: `uv run --project <catalog> domosenso --home <home> <command>`, written `domosenso
  <command>`. Read the last line: `ok` or `FAIL <reason>`.

## 1. Read before touching anything

- `domosenso recommend --from-ha production --have <their devices>`: the component `fits`, or
  `missing ... needs <kind>` (hardware to get first: stop there and say what).
- At the locked tag or the tag they will add
  (`git -C <catalog> show <id>/<version>:components/<id>/component.yaml`):
  `devices`, `integrations` (`source`: `core`, `hacs`, `firmware`; `setup`), `inputs`,
  `artifacts.services` and `artifacts.esphome`, `consumes` (another component this one reads: add
  that one first), `tested`. Then the component's `README.md` and `UPGRADE.md` at that tag.
- `domosenso discover --from-ha production --domain <each integration>`: which are discovered,
  configured, failing or absent.
- Their snapshot (`domosenso snapshot production --out .domosenso/snap/before-<id>.json`):
  for a new component, check whether ids under `provides` already exist and whether `adopt` or
  `update` is the right path.
- For a device in an installed component, read the home inputs and
  overrides, deployed dashboards, and live page selectors to identify existing room bindings
  and view order.

**Trace the device to a view before the first write.** Match the model in `devices/`, find its kind
in `kinds/` and its category in `categories/`, then read the owning component's feature and the
consuming components' inputs and templates. Confirm the actual device, HA area and enabled entities.
If the component is already installed, use its locked release and existing inputs. The device
may add a reading, page, control or status, or may belong only in Home Assistant. For both Ramka
and Pocket, say what will appear, in which room or view, and where it will sit in any existing
rotation. Note missing prerequisites or unsupported views. Check which HA and client serve each
installation in scope, including a standalone tablet.

**Name what you leave out.** Go through the optional inputs of what you switch on. Tell the owner about each one whose absence they
would see (a background, a picture, a scale, a unit, a history), what the screen looks like without it and what it takes to have it.
Describe a view as it will be with their inputs, not as the README describes it at its fullest.

Give the owner that expected display change alongside the prerequisites (integrations, containers,
firmware, secrets). Preserve existing reading sources and page order unless the request changes
them. For example, with `climate-air` and an air-quality sensor in a room without an air page, add
the room at the end of Ramka's air rotation and include its supported readings in Pocket. Keep the
other rooms' readings and positions.

## 2. Add and fill the inputs

For a new device in an installed component, edit the instance inputs and render the affected
components at their locked releases. Check the shared home inputs and any explicit Ramka or Pocket
override that takes precedence. Use the existing room binding when adding a reading to an existing
page. For a new component, start with the catalog add command.

```bash
domosenso add <id>@<version>
```

`add` writes `domosenso/<id>.inputs.yaml` (required inputs with the catalog's fictional example,
optional ones commented) and, once, the home's own files: `instance <path>` lines, among them the
ESPHome device files (`<esphome_dir>/<file>`, one per item of the list input the manifest names) and
the files of each container service (`services/<name>/`). `instance-kept` means the home had that
file: it stays as it is. Replace every example with a value read from their Home Assistant (areas,
entity ids, notify actions: read-only API calls) or asked; say where each came from. A device file
is generated from the inputs: fix an input and `add` again only before the first commit, else edit
the file, which is the home's.

A component whose manifest declares `uses_home` (Pocket, climate-air) reads the home's areas: run the
skill `set-up-areas` now. It asks only what Home Assistant cannot tell (each area's type, which sensor
stands for an area with several) and writes the answers as defaults into `domosenso/home.inputs.yaml`.

## 3. Inside Home Assistant: integrations

For each entry of `integrations`, by `discover`'s answer:

- `configured`: nothing to do. `failing`: show its state, stop until they fixed it.
- `core`, `discovered`: they confirm it in Settings → Devices & services. `core`, `absent`: they
  add it there; the `setup` text says what it asks for (an account, a button on a bridge).
- `hacs`: a Container has no add-on store, but HACS works: if `discover` shows no `hacs` entry,
  they install HACS (hacs.xyz, "Download" for a Container: a script run inside the container, then
  the integration in the UI and a GitHub login on the device page). Then HACS → the `repo` → the
  `tested` version → restart (their yes) → Settings → Add integration. Without HACS: the release
  of `repo` copied into `/config/custom_components/<name>/` through the container (root-owned),
  then the restart and the UI. Record the version under `custom_integrations` in `domosenso.yaml`.
- A frontend plugin from HACS (the Ramka's optional `kiosk-mode`): HACS → Frontend.

Done when `discover --domain <name>` prints `configured <name> 1` (or more).

## 4. Next to Home Assistant: containers

`domosenso status` lists them: `service <id> <name> image <ref> (manual)` or `... build (manual)`.

- **A broker first**, when the component requires kind `mqtt-broker` and `discover --domain mqtt`
  shows no `configured mqtt`: if they already run one elsewhere, use it. Otherwise copy
  `<catalog>/examples/home-template/services/mosquitto/` into the home at `services/mosquitto/` and
  follow its compose file's header on the host. They type each login's password in
  `mosquitto_passwd`; one login per client. Then they add the MQTT integration (Settings → Add
  integration → MQTT, host = the Docker host, the `homeassistant` login).
- **Each service:** `add` copied its files to `services/<name>/`. Read its compose file and the
  component's README for the env file (`env_example` → `.env` or the name the compose file uses,
  filled with addresses and logins; passwords by them, on the host, never in the repository). Then,
  with their yes: copy the directory to the host next to their other services, and
  `ssh <host> "cd <dir> && <docker> compose up -d"` (`--build` for a `build` service; on a Synology
  the compose command may be `docker-compose`). Check `<docker> ps` and the container's log for the
  line the README names. Commit the home's copy (never the filled env file: list it in
  `.gitignore` if its name is not covered).

## 5. On the devices: ESPHome and firmware

**ESPHome** (`artifacts.esphome`): there is no ESPHome container or dashboard; the CLI runs on their
computer through `uvx`, at the version the catalog pins.

1. Secrets: `domosenso status` prints `esphome-secret <key> missing` for each key the device files
   read that `<esphome_dir>/secrets.yaml` lacks. They create that file (git-ignored by the home's
   `.gitignore`): the Wi-Fi name and password (2.4 GHz: an ESP32 has no 5 GHz) typed by them; an API
   key from `openssl rand -base64 32`, which you may generate into the file without printing it.
2. Check, from `<esphome_dir>`: `uvx esphome@<tested esphome version> config <file>` then `compile
   <file>`, for every device file. Both are yours to run; they write nothing to a device.
3. Flash, by them: the board on USB, `uvx esphome@<version> run <file>` and pick the serial port
   (if none shows, hold the board's button while plugging in). Later updates the same command over
   Wi-Fi. A board on the factory image (`artifacts.esphome.factory`) is adopted instead (the
   component's README).
4. Each board then appears in Home Assistant as a discovered ESPHome device: they confirm it with
   the API key. Reserve its address in their router.

**Firmware** (`status`: `firmware <id> <name> <version> (manual)`): the release file `asset` of
`repo` at `version`, from the project's GitHub releases page. Give them the `flash` command with
`<port>` and `<asset>` filled in and the `setup` steps (the component's README has them in full). A
flash that erases a board in use erases its pairings: ask first.

## 5.0 Electricity (`energy`, `energy-meter`, `installation-diagram`, `appliances`)

Run the skill `set-up-energy` before filling their inputs: what a reading measures and its sign have to be settled with
the owner, and it says which views the home's meters allow.

## 5.1 The audio-sensor (only for `audio-sensor`)

An M5Stack Atom EchoS3R per room (SPEC-018). Ask, per sensor: the room and the Home Assistant area,
and whether it is the music source (`music: true`; at most one sensor).

- **`entities:` ids from Home Assistant, read-only.** HA builds the ids from the device and area
  names when the board is adopted, so the default guess is wrong for a renamed or adopted board.
  Read `GET /api/states` for each key of `entities:` (spectrum, level, peak, ...). An adopted board
  can have both id styles, and ESPHome text sensors show as `sensor.*`: take the id that exists and
  has a state.
- **The first flash and the factory image, by them.** Name both: download mode (hold the button
  while plugging in USB-C), `uvx esphome@<tested version> run <device file>`; a board nobody
  configured yet takes `esphome/audio-sensor.factory.yaml` (Improv, then adoption in an ESPHome
  Device Builder, which writes its own device file: add `area:` and the OTA `encryption:` by hand).
  A Container home without a Device Builder container flashes the device file over USB instead.
  Then they confirm the discovered ESPHome device with the API key.
- **When `ramka` is installed**, ask: "Show this sensor's music on the Ramka: Spectrum, Level, or
  keep Classic?" Then:
  1. set `music_visual: spectrum` or `level` in `domosenso/ramka.inputs.yaml` (Classic: leave it
     absent); `music_visual_options` is optional, the look is tuned live;
  2. `domosenso render audio-sensor ramka` (ramka at 0.4.0 or newer; it reads the music sensor's
     aliases);
  3. only when `domosenso status` prints `missing-dashboard-entry dashboards/ramka-settings.<lang>.yaml`:
     add the Ramka settings dashboard to `configuration.yaml`, one entry for the home's language
     (`ramka/README.md`, "Settings page": `lovelace: dashboards: ramka-settings:` with
     `mode: yaml`, `filename: dashboards/ramka-settings.<lang>.yaml`, `require_admin: true`);
     a restart is theirs;
  4. tell them: the visual type and the palette (Basic) and every parameter (Advanced) are tuned
     live in Home Assistant, **Ramka settings, Music**, and show on the tablet at once.
- **Calibration:** the offset starts at 0, so `sensor.music_level` is dBFS plus 0 until measured.
  The Music page's Advanced block (measured offset, note, Apply) sets it against a reference meter
  (`audio-sensor/README.md`, "The music source and calibration").

## 5.2 Plants (only for `plants`)

One sensor per plant, added one at a time (`plants/README.md`, "Adding a plant"). For each plant ask
the name, the room, a photo, and **whether it grows in soil or in hydroculture** (clay pebbles over
a water reservoir with a float gauge; common in Swiss and German homes). Then:

- **Soil:** all four readings count; the bands are the species' or the defaults.
- **Hydroculture:** say why only part of the sensor is used, before writing the inputs: the prongs
  reach only the pebbles above the water, so moisture stays near 0 % and conductivity at 0 whatever
  the reservoir holds; light and temperature come from the sensor's head and are real. Give that
  plant `medium: hydroculture` (SPEC-048; no moisture or conductivity band with it), so it is judged
  on light and temperature only and never pushes "needs water"; the float gauge stays the watering
  signal. Such
  a sensor may never show on `sensor.plants_unplaced_in_soil` (it waits for moisture above 0): find
  it by its discovery name.
- Read each new sensor's signal strength: below about -90 dBm it needs a nearer proxy.

## 5.3 The knob (only for `knob`)

A handheld round controller on a Guition JC3636K718C (SPEC-059, `knob/README.md`). Three parts,
each the owner's hands: the firmware, the HACS integration `domosenso_knob`
(https://github.com/docere-priv/domosenso-knob) and the settings dashboard. Before the first
write, name all three and that the board's vendor firmware is replaced as a whole.

- **Inputs:** `nodes`, one `{name, friendly_name?, area?}` per knob; `area` is the Home Assistant
  area the device sits in (read it from their areas). `add` writes one device file per node.
  With home inputs (`home_inputs` in `domosenso.yaml`) `render` also writes `packages/knob.yaml`,
  `sensor.knob_home_rooms`: the rooms' order and each room's player. Read their areas' players
  first: an area with several players, or a player without an area, needs the home inputs' room
  `media` (or the player chosen later on the card), else a turn in Media moves the wrong player.
- **Secrets:** `wifi_ssid`, `wifi_password`, `api_encryption_key` in `<esphome_dir>/secrets.yaml`,
  as in section 5.
- **Firmware, by them, in this order** (`knob/README.md`, "Install" 2-4): the board in download
  mode (power switch off, hold BOOT, switch on, release); the 16 MB factory backup with `esptool
  read-flash` (keep it outside every repository); the factory image over USB from a catalog
  checkout at the tag (`uvx --from esphome==<tested> esphome run
  components/knob/esphome/knob.factory.yaml --device <port>`); then **at once** the device file,
  over USB too (`uvx esphome@<tested> run <name>.yaml --device <port>`), because the factory image
  has an open access point and OTA without a password. Over the air ESPHome refuses this flash: the
  device file encrypts OTA and the factory image offers no key. After each USB flash they switch the
  board off and on, without BOOT: it stays in download mode, dark, until then. Later versions go
  over the air. You run `config` and `compile` of the device file; the flashes are theirs.
- **Adoption:** Settings → Devices & services → Discovered → ESPHome, with the API key. *Allow the
  device to perform Home Assistant actions* is **not** needed: tell them to leave it off.
- **Integration:** HACS → Custom repositories → `https://github.com/docere-priv/domosenso-knob`,
  type Integration → download the version `knob/UPGRADE.md` pairs with the firmware → restart
  (their yes) → Add integration → Domosenso Knob → pick the knob. Done when `discover --domain
  domosenso_knob` prints `configured domosenso_knob 1` and the knob shows the Apartment instead of
  "Waiting for Home Assistant".
- **Settings dashboard:** `render` writes `dashboards/knob-settings.<lang>.yaml` and the card. When
  `status` prints `missing-dashboard-entry dashboards/knob-settings.<lang>.yaml`, add the
  `lovelace: dashboards:` entry from `knob/README.md` (`mode: yaml`, `require_admin: true`) to
  `configuration.yaml`, then plan and deploy (section 6). The rooms, views, players, favourite
  scenes, quick actions (their own automations, scripts, scenes, buttons) and the radar link are
  set there by them; nothing of it is a render input.
- **Verify, read-only:** the knob's device has `number.<knob>_dim_after`, `_dim_level`,
  `_active_brightness`, `_volume_step`, `_brightness_step` and `select.<knob>_start_view` (Home
  Assistant may put the area's name in front of `<knob>`); `sensor.knob_home_rooms` exists when the
  home has home inputs; `uvx esphome@<tested> logs <name>.yaml` shows `set_model: <n> bytes` and an
  `event ...` line per turn or tap. Ask them to hold for the menu and turn the volume in Media.
- **Stays manual:** every flash, the factory backup and its restore, HACS and the integration's
  setup, the restart, all settings on the card. `OTA ... No route to host` on macOS is Local
  Network privacy for Python (`knob/README.md`, "Troubleshooting"), not a broken knob.

## 6. Render, plan, apply, verify

Before production approval, inspect the rendered Ramka and Pocket changes against the deployed
baseline. Check that each relevant page binds the intended HA entities, displays the expected
readings or controls, and keeps the previous order and navigation unless agreed otherwise. For a
new page, check both its place in the rendered list and the selector or swipe range that reaches
it. Use the home's staging instance when available.

Look at each new or changed view as the person in front of it will: does it say something, and can it be read from where they
stand? Loading without an error is not enough. Look at it with data and in its quiet state (no rain, nothing playing, no
warning), at the size of their screen. Show the owner both and name whatever looks empty, coarse or unfinished yourself; do not
wait until they find it.

Include the expected visible result and the
evidence in the deployment plan, and explain any gap between the requested and supported screens.

```bash
domosenso render                      # all locked components, including consumers of shared inputs
domosenso status                      # no unclassified line; the manual lines are what is still open
domosenso deploy production --plan    # (staging first if the home has one)
```

Explain the plan as `onboard-home` section 8 does, then only on their typed yes:

```bash
domosenso snapshot production --out .domosenso/snap/before-<id>.json   # if not taken in step 1
domosenso deploy production --apply --confirm <hash>
domosenso verify production --baseline .domosenso/snap/before-<id>.json
```

`verify` waits until Home Assistant is `RUNNING` and gives entities that are `unknown` or
`unavailable` right after the deploy up to 180 s to come back (`wait running <seconds>`,
`settled <n> after <seconds>`), so run it once and read its last line: a `FAIL` is a failure, not
the restart. `--no-wait` reports such entities as `pending <part> <id>` and ends `FAIL <n> pending`.

Then check what the component provides, read-only: each applicable entity of `provides` exists and
has a state, and container state comes through (the bridge's first frame, the broker's clients).
For Ramka, use the reload button (`input_button.<prefix>_reload`) as needed. Verify the planned
views and navigation on the actual Ramka and Pocket clients. If the home also has a standalone
tablet, check its own HA, entity bindings and Frame Pilot separately. Record any gap with the
affected client, cause and next step. Deployment approval applies to the named target.
Commit the home with what was done and what is still open (a board not flashed yet, a login not
made).

## Done means

`status` shows the component locked and no `unclassified` line; every `integration`, `service`,
`firmware` and `esphome-secret` line it printed has been dealt with or is written down as open in
the commit; `verify` ended in `verified`.
