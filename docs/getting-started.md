# Getting started: your own home on Domosenso

Build a separate Home Assistant project from the shared component catalog.

Planning a wall display? Check the [Android tablet requirements](tablet-requirements.md)
before choosing a tablet or deciding where to run Home Assistant.

## Start here: `/onboard-home`

Clone this repository with its tags, open it in Claude Code and type `/onboard-home` (Codex: ask for
the `onboard-home` skill). The agent asks about your Home Assistant host and how you will reach it,
reads your hardware and the integrations Home Assistant discovered on your network (`domosenso
recommend --from-ha`, `domosenso discover`), recommends components and the hardware still missing,
explains the Ramka and checks your tablet if you want one, creates your home repository in a
directory outside this one, offers to keep it in a private GitHub repository, adds `backup` with values read from your Home Assistant, and stops at
`deploy production --plan`. It reads your Home Assistant freely and writes nothing to it until you
type yes. From an empty directory instead: tell the agent to read
`<catalog>/.ai/skills/onboard-home/SKILL.md` and follow it.

The rest of this page is what the skill does, step by step, for reference.

## Release status (2026-10-23)

- The selected released components have field evidence from one personal installation. This is
  an early-stage framework, not a record of completed customer projects. Check each manifest's
  `tested.homes`; an unknown count and zero tested homes mean different things.
- The supported onboarding path is **Home Assistant Container** on a Docker host reached over
  key-based SSH. Home Assistant 2026.9.2 is the checked baseline. The existing-installation path
  has been used on a Synology NAS; other hosts need validation. Home Assistant OS
  has a deploy target of its own, tested in one home with one component: [below](#home-assistant-os).
- Ramka's published `ramka/0.2.0` release supports optional climate, air, plants and photo pages.
  Its one tested layout covers 1024–1280 × 720–800 CSS px in landscape. The manifest contains
  `media_player_contract`; the documented audio integration was tested with Hegel H400 through
  `hegel_streaming`. Other players need their own contract and behavior checks.
- The host-installation path, tablet probe and HTTP proxy tools exist and have local-container
  checks. This does not establish field validation on every host or tablet. There is no
  installable scene-simulation staging environment for a new home yet.
- `remote-access` is development work: it has **no published component tag** and its manifest
  records zero tested homes as packaged. It is not included in the released website catalog.
  Do not present it as an installable release or automatically add it during onboarding.
- The framework is licensed under [Apache-2.0](../LICENSE), including commercial use. See the
  [license scope for historical releases](licensing.md). Keep your home repository private;
  the framework license does not require you to publish its configuration.

## What you need

- A Home Assistant Container you can reach over SSH with `docker` (a Synology NAS works). For
  deployments, create a long-lived access token from a Home Assistant administrator profile and
  save it in a file outside any repository.
- On your computer: `git`, [`uv`](https://docs.astral.sh/uv/), `ssh` and your coding agent.
  Docker is needed on the Home Assistant host; local Docker is needed for framework checks,
  not for the normal onboarding path.
- This repository cloned, with its tags: `git clone https://github.com/zerostorypoints/domosenso.git`, then `uv sync`
  in it (the command reads components only from tags such as `ramka/0.2.0`). You only read from
  this clone; a change to the catalog is a pull request from your fork (CONTRIBUTING.md).

## Home Assistant OS

Tested in one home on 2026-12-24 (SPEC-098): Home Assistant OS 18.4 on a generic x86-64 machine, Home
Assistant 2026.12.3, *Advanced SSH & Web Terminal* 24.2.1; the component `weather` deployed, rolled
back and deployed again. Other components are not tried there. Supervised installs are not supported.

`domosenso` reaches Home Assistant OS through the app *Advanced SSH & Web Terminal* (Home Assistant
Community Apps), which you install and configure yourself:

1. Under `ssh`: a `username`, your public key in `authorized_keys`, and `password` left empty.
2. *Protection mode* **off**. The app needs Docker to run the full configuration check in the Core
   container; the Supervisor's own check says nothing about an automation blueprint that failed.
3. *Start on boot* and *Watchdog* off. Start the app before `check-target`, `snapshot` or
   `deploy --plan`, and stop it only after `verify` has passed: `verify` reads the target through it
   too. Start it again for a `rollback`.

**What this costs:** while the app runs with Protection mode off, whoever holds the SSH key has full
control of the machine. Never forward its port on the router.

Connect once by hand (`ssh <username>@<host>`) to accept the host key, then declare the target:

```yaml
targets:
  production:
    kind: ssh-haos
    host: <username>@<host>
    url: http://<host>:8123
    token_file: ~/.config/domosenso/<home>.token
```

`domosenso check-target production` tests it without writing. The component `backup` is for Container
only: turn on Home Assistant's automatic backups instead (Settings → System → Backups), with a copy
off the machine.

After a `rollback` that changes which notice kinds are installed (it takes out a component with
notices, or an update that changed them), `verify` ends in `FAIL` on its notices lines
(`producer-unavailable`, `index-differs`): it compares Home Assistant with what the repository
renders, which is still the newer state. Do not deploy because of it. The automations, scripts and
entities lines compare with the baseline. The check is the same on every kind of target.

## What runs where

Home Assistant Container has no add-ons. What an add-on does on Home Assistant OS runs here either
as its own container next to Home Assistant or on your computer. `domosenso deploy` installs only
the catalog's files in `/config`; every other part below is installed by hand (or by your agent,
with your yes: the skill `add-component` walks one component through all of it). `domosenso add`
writes the home's copies of the ESPHome device files and the container services' files, and
`domosenso status` lists what is still manual (`integration`, `service`, `firmware` and
`esphome-secret` lines). Every part a released component uses, and what it is: a ready package or
image, or code from this catalog.

**Inside Home Assistant** (`/config` of the container)

| part | for | what it is | how it gets there |
|---|---|---|---|
| built-in integrations: `esphome`, `mqtt`, `hue`, `tplink`, `xiaomi_ble`, `ruuvitag_ble`, `private_ble_device`, `plant`, `caldav`, `met`, `mobile_app`, `backup`, … | each component's `integrations` | part of the Home Assistant image | nothing to install; you add each in Settings → Devices & services |
| `bermuda` (agittins/bermuda, tested 0.8.7) | `bermuda-presence` | third-party custom integration (Python) | HACS, or its release copied into `custom_components/`; then a restart and the UI |
| `hegel_streaming` (zerostorypoints/hegel-home-assistant, tested 0.1.7) | `media` | custom integration (Python) | as `bermuda` |
| `domosenso_knob` (docere-priv/domosenso-knob, tested 0.1.0) | `knob` | custom integration (Python), written for the catalog | as `bermuda` (HACS custom repository) |
| `kiosk-mode` (NemesisRE/kiosk-mode) | `ramka`, optional | third-party frontend plugin (JavaScript) | HACS → Frontend (`docs/tablet-setup.md`) |
| packages, blueprints, dashboards, the Ramka's cards (`www/domosenso/ramka/<version>/`), shell scripts (`shell/prune_backups.py`, `shell/ramka_pick.py`, `shell/ramka_index.py`, run by the container's Python) | each component's `artifacts` | code from this catalog, rendered with your inputs | `domosenso render`, then `domosenso deploy` |

**Next to it, on the Docker host** (one container each, host network)

| part | for | what it is | how it gets there |
|---|---|---|---|
| MQTT broker | `awnings` (any device that speaks MQTT) | ready image `eclipse-mosquitto:2.1.2-alpine`, the home's own (one broker serves every MQTT device) | the home template's `services/mosquitto/` (compose file and config: no anonymous access, one login per client), copied into the home when it has no broker |
| frame bridge | `awnings` on ESPSomfy-RTS | **code from this catalog**: `bridge.py` and a `Dockerfile` on `python:3.14-slim` with `websockets` 15.0.1 and `paho-mqtt` 2.1.0; no image is published | `add` copies the files to the home's `services/frame-bridge/`; from there to the host, `bridge.env` from `bridge.env.example`, then `docker compose up -d --build` |
| `cloudflared` connector | `remote-access` (unreleased) | ready image `cloudflare/cloudflared:2026.10.1` | `add` copies the compose file to the home's `services/cloudflared/`; on the host with the tunnel token in a file, `docker compose up -d` |

On a Synology, ACLs override `chmod`: a folder that has one shows a `+` after its mode in `ls -l`. A
service container must run with the group the ACL grants (`PGID`), or it cannot write to its folders
(seen on Synology DSM with Home Assistant 2026.9.2 Container).

**On your computer**

| part | for | what it is | how it gets there |
|---|---|---|---|
| the `domosenso` command | everything | code from this catalog | `uv sync` in the catalog clone |
| ESPHome CLI | `bermuda-presence` | ready package from PyPI | `uvx esphome@2026.9.1`, nothing installed |
| `esptool` | `awnings` | ready package from PyPI | `uv run --with esptool esptool …`, nothing installed |

**On the devices**

| part | for | what it is | how it gets there |
|---|---|---|---|
| ESPHome firmware (BLE proxies, radar boards) | `bermuda-presence` | compiled on your computer from the home's device file (`add` writes one per proxy from the inputs), which pulls the component's ESPHome package from this repository at its tag (`github://zerostorypoints/domosenso/components/bermuda-presence/esphome/ble-proxy.yaml@bermuda-presence/0.2.1`) | first flash over USB, later over Wi-Fi |
| ESPHome firmware (the awnings' radio node) | `awnings` 0.5.0, `firmware: esphome` | compiled with ESPHome 2026.11.0 on your computer from the home's device file (`add` writes it from `esphome_nodes`), which pulls `github://zerostorypoints/domosenso/components/awnings/esphome/node.yaml@awnings/0.5.0` and `shade.yaml` once per cover at the same tag; the external component `swoboda1337/somfy-esphome` is pinned at a commit. No frame bridge | first flash over USB (the listen image `listen.factory.yaml` first, for the addresses and the frequency), later over Wi-Fi |
| ESPSomfy-RTS 2.4.6 | `awnings`, `firmware: espsomfy-rts` (default) | ready binary from the project's GitHub releases (rstrouse/ESPSomfy-RTS, `SomfyController.onboard.esp32.bin`) | `esptool` over USB (`erase-flash`, then `write-flash 0x0 <bin>`); Wi-Fi and the radio pins afterwards in its own web page |
| the knob's ESPHome firmware | `knob` | compiled on your computer: the first time the factory image from a catalog checkout (`components/knob/esphome/knob.factory.yaml`), then the home's device file, which pulls the component's package at its tag | the factory image over USB once, the device file over Wi-Fi right after and for every update |
| Home Assistant Companion app | `ramka` | ready app from the Play Store; Android System WebView 123 or newer comes with Android | the tablet's store (`docs/tablet-setup.md`) |

ESPHome has no container and no dashboard here. Home Assistant's built-in ESPHome integration talks
to each board over its native API (port 6053); compiling and flashing is the CLI on your computer,
`uvx esphome@2026.9.1 run <device>.yaml`. The board's Wi-Fi name and password go into the firmware
at that flash, from the home's `esphome/secrets.yaml` (a git-ignored link into the home's private
folder, "First steps"), so joining the Wi-Fi and the
first flash are one step. The ESPHome dashboard can run as one more container next to Home
Assistant (`ghcr.io/esphome/esphome`, host network); the catalog does not test that.

`--device <port or host>` names where the firmware goes: the USB port for the first flash, the
board's name or IP address over Wi-Fi afterwards. `run` keeps following the board's logs after the
upload, so one terminal tab runs one command at a time (seen with the ESPHome 2026.9.1 CLI).

## The components

| component | needs | gives you |
|---|---|---|
| `ramka` | an Android wall tablet with the HA Companion app, presence (a radar or Bermuda) | the wall-tablet dashboard: clock, weather, climate, air, plants, photos, calendar, controls |
| `backup` | — | nightly backups with retention, backup sensors, an alert when backups stop |
| `climate-air` | temperature/humidity sensors per room, a `weather` entity | indoor averages and extremes, outside figures, most humid room, lowest battery |
| `bermuda-presence` | ESPHome BLE proxies (M5Stack Atom Lite) and the Bermuda integration | which room each phone is in |
| `plants` | Mi Flora sensors | plant entities, water reminder, silent-sensor alert |
| `awnings` | Somfy RTS awnings, a radio node on ESPSomfy-RTS or ESPHome | MQTT covers, wind sensor watch, sunset retract |
| `lights` | Hue rooms | room lights that follow reachable bulbs, lights-on count, lowest Hue battery |

Each component's `component.yaml` lists its inputs (your entity ids, names, rooms) and what it
provides; its `README.md` has field notes. `calendar`, `media`, `weather` describe what the Ramka reads.

## First steps (by hand)

Which components your devices satisfy, from the catalog's newest tags. With a running Home Assistant,
let it read the hardware (read-only; the token stays in its file):

```bash
uv run --project ~/path/to/domosenso domosenso recommend --catalog ~/path/to/domosenso --from-ha http://homeassistant.local:8123 --token-file ~/.config/ha-token
```

What Home Assistant found on your network and has set up, and whether it has an integration you
name (read-only):

```bash
uv run --project ~/path/to/domosenso domosenso discover --from-ha http://homeassistant.local:8123 --token-file ~/.config/ha-token --domain workday
```

Or name the devices yourself, and add what Home Assistant does not know yet the same way:

```bash
uv run --project ~/path/to/domosenso domosenso recommend --catalog ~/path/to/domosenso --have tapo-t315 network-audio-player
```

Then the home repository:

```bash
mkdir ~/my-home && cd ~/my-home && git init
uv run --project ~/path/to/domosenso domosenso init --catalog ~/path/to/domosenso
```

`init` writes `domosenso.yaml` (targets, components, local files) and a lock file. Copy
`examples/home-template/.gitignore` from the catalog into the home: it keeps `secrets.yaml`, gate
codes (`*.code.yaml`), tokens, `.storage/`, the database and `.domosenso/` out of git.

`init` also writes `id`, which names the home's private folder `~/.config/domosenso/homes/<id>/`
(under `$XDG_CONFIG_HOME` when that is set). Files git must not hold and you cannot regenerate live
there, laid out as in the home, and the home holds links to them: ESPHome's `esphome/secrets.yaml`,
and a gate's captured code from gate-remote. Write such a file in the home, then move it out:

```bash
uv run --project ~/path/to/domosenso domosenso private adopt esphome/secrets.yaml
```

A new clone or git worktree of the home has no links yet: `status` names them
(`private-link <path> missing`) and `domosenso private link` creates them. Removing a worktree removes
only the links. The folder holds the only copy of these files, so include it in your backup; Time
Machine and most backup tools cover `~/.config` unless it was excluded.

If you want the home on GitHub, make it **private**: it names your rooms, devices and entities. Check
that `git ls-files` lists none of the ignored files above and nothing with `token` in its name. If
one is tracked, untrack it (`git rm --cached <path>`) and commit before you push. Then:

```bash
gh repo create <you>/<home name> --private --source . --remote origin --push
```

Done when `git remote -v` shows `origin`. From then on, every change goes on a branch with a pull
request.

A work branch in a new home repository can end up tracking `origin/master`, and a plain `git push`
would then go to `master` (seen on the first outside install, Home Assistant 2026.9.2 Container).
Create the branch with `git switch -c <branch> --no-track` and check it before the first push:
`git rev-parse --abbrev-ref <branch>@{upstream}` must answer `fatal: no upstream configured for
branch '<branch>'`. If it names a branch, `git branch --unset-upstream <branch>`. The first push is
`git push -u origin <branch>`.

Then, for each component you want:

```bash
uv run --project ~/path/to/domosenso domosenso add backup@0.1.0
# fill domosenso/backup.inputs.yaml with your values
uv run --project ~/path/to/domosenso domosenso render
uv run --project ~/path/to/domosenso domosenso status
```

Describe your Home Assistant as the `production` target in `domosenso.yaml` (SSH host, container,
config path, URL, token file), then test what you wrote; it only reads:

```bash
uv run --project ~/path/to/domosenso domosenso check-target production
```

It prints `ok api`, `ok ssh`, `ok config`, `ok docker` and ends with `ok`, or stops at the first
check that fails with `FAIL <reason>`. `normalised url <from> -> <to>`: write the second value as
`url:`. `FAIL docker needs a password`: the deploy runs unattended, so the docker command must not
ask. The lines before it are the fix for your host: `sudoers <rule>` is the rule to add on the host
(a file under `/etc/sudoers.d/`, edited with `visudo -f`; it names docker's full path, a rule for
`docker` alone does not match) and `docker: <value>` is what to write as `docker:`. `init` takes the
same answers as options (`--target production --host <user@host> --container <name> --config <dir>
--url <url> --token-file <file> [--docker <command>]`), writes the target and runs these checks.

Rendered packages load only through
`homeassistant: packages: !include_dir_named packages`: copy your `configuration.yaml` from Home
Assistant into `home-assistant/configuration.yaml`, add that line if it is missing, and the deploy
carries it from then on (`secrets.yaml` and `.storage/` stay where they are). Then:

```bash
uv run --project ~/path/to/domosenso domosenso snapshot production --out before.json   # read-only
uv run --project ~/path/to/domosenso domosenso deploy production --plan                 # read-only
uv run --project ~/path/to/domosenso domosenso deploy production --apply --confirm <hash>
uv run --project ~/path/to/domosenso domosenso verify production --baseline before.json
uv run --project ~/path/to/domosenso domosenso rollback production                      # if needed
```

`verify` waits for Home Assistant to finish starting and, right after a deploy, gives entities up to
180 seconds to come back before it reports them (`--settle <seconds>` for a longer window). After a
`rollback`, run the same `verify` from the same checkout: it then expects the notices the target had
before the deploy, not those of the component you took back.

`deploy --plan` lists what would change, and files on your HA that the home repository does not know
about ("orphans"); decide each before `--apply`. The deploy backs up what it replaces and restores it
by itself if `check_config` fails.

The deploy versions the Lovelace resource URLs: a component's card carries the `?v=<hash>` its render
recorded, and a `/local/` URL under `resources:` in `domosenso.yaml` gets `?v=` with the first eight
characters of its file's sha256, so a changed file is a new URL. Write the bare URL there; do not add
`?v=1` by hand (an agent did on a first outside install, Home Assistant 2026.9.2, and had to undo it).

Start small: `backup` first (no hardware), then one component whose hardware you have.

## With a coding agent, after onboarding

`/onboard-home` copies `examples/home-template/AGENTS.md` and `CLAUDE.md` into your home repository
and fills in the placeholders (host, container, paths). From then on open the agent in your home
repository for everyday work; it may read your Home Assistant freely and asks before any write to it.

## Giving back

A component you change or add goes back as a pull request to this repository: spec first for a new
component (`.ai/specs/`, skill `write-component-spec`), `tools/check-all.sh` green, nothing from your
household in the catalog (inputs carry it). A verified test in another home can support updating that component’s recorded field evidence.
It does not change the counts for unrelated components.
