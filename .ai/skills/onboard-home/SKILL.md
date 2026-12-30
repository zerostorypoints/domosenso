---
name: onboard-home
description: Use when someone wants to set up or resume a home, adopt an existing HA installation, explore a demo or choose a Frame profile. Discover private projects, check current evidence and prepare a reviewed plan in the owner's language.
---

# onboard-home

Use [Home onboarding and management](../../../docs/HOME_ONBOARDING.md) for SPEC-120.
Build on SPEC-009, SPEC-011 and the inspection guide. The agent runs operator commands.

After creating a private worktree with `init --onboard`, read it with
`domosenso --home <worktree> context --task resume-home`. Keep the first visit free of
hook setup prompts. Only for requested edit protection use `start --setup-hooks`.
Explain the affected files. Trust belongs to the owner.

## Rules for the whole session

- **Reads are free, writes need a typed yes.** Reading their Home Assistant (REST/websocket GETs,
  `domosenso recommend`, `discover`, `check-target`, `snapshot`, `deploy --plan`, `ssh ... cat`, `docker ps`) needs
  no go-ahead. Anything that writes to it — `deploy --apply`, `rollback`, a service call, a restart,
  a file copy, a config flow, a UI or registry change — needs their go-ahead typed in this session,
  each time.
- **The token never shows.** They create a long-lived access token in their HA profile and save it
  in a file outside every repository (`chmod 600`). Never ask them to paste it into the chat; read
  it only as `$(cat <token file>)` inside a command, never print it.
- **The home is not the catalog.** The home repository is a directory outside this catalog checkout
  (refuse a path inside it). Nothing of the household — names, rooms, entity ids, hosts, device names
  from a scan, the token path — goes into the catalog checkout, a pull request or an issue on it.
- **Their accounts are theirs.** Never create their Home Assistant owner account, a token, a
  Nabu Casa or Cloudflare account, and never type a password or a pairing code for them.
- **Say what is not ready**, once, before they decide (section "Not ready").
- Commands: `uv run --project <catalog> domosenso --home <home> <command>`, written below as
  `domosenso <command>`. Every one ends with `ok` or `FAIL <reason>`; read that line. `--json` prints
  one object (`lines`, `data`, `result`, `reason`), not a list: `<catalog>/schemas/report.schema.json`
  is its shape, read it instead of guessing. Before `init`
  there is no home: pass `--from-ha <HA URL> --token-file <token file>` (and `--catalog <catalog>` to
  `recommend`); after `init`, `--from-ha production`.

## 0. Start with the goal

Verify the actual checkout, linked worktree, branch and instructions for each repository.
If launched from a parent workspace, explicitly read the selected worktree's AGENTS.md,
CLAUDE.md and applicable skills. Check the catalog's workspace guard and skill links.
Run `domosenso --home <worktree> start --check` from the trusted catalog. If using hooks, check the current
client's own SessionStart and guard denial separately. Report missing hook records
independently of CLI results. Keep home and catalog work separate.

If the owner wants edit protection and hooks await approval, show the project path and both
commands. Give the [steps for their client](../../../docs/HOME_ONBOARDING.md#review-project-hooks)
in their language. Leave trust decisions to the owner. After approval, verify the
resumed session or a new one in an unoccupied worktree. Follow the [verification steps
for the selected directory](../../../docs/AGENT_WORKFLOW.md#activate-and-verify-on-each-machine).
A successful parent test covers only the parent.

Ask for the owner's goal and resolve only the missing facts. Check for an existing home in
the current directory and run `domosenso homes --root <workspace> --json` on the intended
parent. Reconcile linked checkouts with their Git common directory. A missing id, a duplicate
or a stale checkout needs a journal check. Do not select a home by name or device alone.

- **Existing project.** Read its rules, lock, notes, private journal and `status`.
  Inspect existing evidence first. Continue with the requested capability. Skip init.
- **Existing installation without a project.** Inspect an approved HA copy as in
  [installation inspection](../../../docs/INSTALLATION_INSPECTION.md). Prepare a linked private
  worktree and use section 6 with `--backup`. For an incomplete export use `--snapshot` only from the same home and period.
  Check local overrides, existing inventory, bindings,
  history and client behavior before suggesting a render. No SSH required for this step.
- **Standalone.** Confirm which device hosts HA. Use the [Frame guide](../../../docs/FRAME_INSTALLATION.md).
  Use `--onboard standalone` without a deployment target. Preserve its own data. Skip Container
  steps, Companion commands and cross-home deployment.
- **Demo.** Use the catalog's fictional demo only. Skip private setup, access and deployment.
- **Running HA or no HA yet.** Continue below for supported hosts. For exploration use
  `recommend --have` or read-only HA discovery first. Request SSH details only for host work.
  If hardware is undecided, a private `--onboard unknown` project can start offline.

Check the selected catalog's local tags before recommending releases. Show what already works,
what is missing, how the desired screen or automation will behave, and one proposed package.
Offer an isolated preview before the deployment decision. Do not require GitHub for local work.

## 1. Interview: host and access

One short question at a time, with a default where there is one.

1. **Home Assistant host.** Home Assistant Container on a Docker host reached over SSH: a Synology
   NAS is tested; a mini PC or any Linux box with Docker takes the same path and is untested (their
   home would test it — say so). Home Assistant OS has a deploy target tested in one home with one
   component (SPEC-098): say so, and follow section 1.2 when they want to go on. Home Assistant Core and
   Supervised are not supported: say so and stop if that is what they run.
2. **Does Home Assistant run already?** If not, install it on their Docker host (section 1.1),
   then go on.
3. **SSH login** `user@host`, key-based (the command runs ssh with `BatchMode=yes`: a password
   prompt fails). **Docker command** on the host: `docker`, or on a Synology often
   `sudo -n /usr/local/bin/docker`. **Container name**, **config path on the host** (the directory
   mounted as `/config`), **HA URL** as seen from their computer, **token file** path. Take the
   answers as typed and do not debug them by hand: `domosenso check-target` tests each one in step
   6 and names the fix.
4. **How they will reach Home Assistant.** Explain the ways and record their choice
   in the private handoff:

   | way | what it needs | in Domosenso |
   |---|---|---|
   | browser at home | `http://<host>:8123` | works |
   | Companion app (Android, iOS) at home | the app, the URL as its internal URL | works; the Ramka runs on the Android app |
   | remote: Nabu Casa cloud | a subscription, set up in HA's UI | should work with a Container; not tried here |
   | remote: Cloudflare Tunnel | a domain on Cloudflare, `cloudflared` as a compose service, Home Assistant trusting the proxy | development only: `remote-access` has no published tag and zero packaged-home tests; do not add it as a released component |
   | remote: VPN (Tailscale, WireGuard) | an agent on the host and on every phone | not in the catalog |
   | port forwarding on the router | — | advise against it |

   Change nothing on their router, at Cloudflare or at Nabu Casa.
5. **A dedicated screen?** Identify HA web, Companion, native Frame or standalone.
   Read the selected release and actual dashboard before applying the client-specific steps below.
6. **What they want**: wall tablet, climate overview, backups, plants, lights, presence, awnings,
   music on the tablet, electricity (solar panels, battery, tariff, what the washing machine does: later, with the
   skill `set-up-energy`), anything else.
7. **Home name** (one word for the directory and `AGENTS.md`, not a person's name), **where** the
   home repository goes (default `~/<name>-home`), **language** of the home repository's text.

## 1.1 Installing Home Assistant (only when they have none)

Ask the SSH login and the docker command first (item 3), and the directory on the host for the
config (Synology: under `/volume1/docker/`). Then:

1. Check read-only: `ssh <host> <docker> ps` works, nothing listens on port 8123
   (`curl -s -o /dev/null -w '%{http_code}' http://<host>:8123/` gives `000`), and the compose
   command exists: `ssh <host> <docker> compose version` (on a Synology it may be `docker-compose`
   or Container Manager's "Project"; inference — use what answers).
2. Show them `<catalog>/examples/home-template/services/home-assistant/compose.yaml` and what it
   does: the pinned image, host networking (discovery), `privileged` and `/run/dbus` (Bluetooth,
   USB — drop them if the host has neither), restart unless stopped. After their **yes**: copy it to
   the host (`scp` into the config directory's parent) and start it:
   `ssh <host> "cd <dir> && HA_CONFIG=<config dir> TZ=<their time zone> <docker> compose -f compose.yaml up -d"`.
   The file goes into the home repository too (`services/home-assistant/compose.yaml`, step 6).
3. Wait until `curl -s http://<host>:8123/api/onboarding` answers (no login needed; it lists the
   first-run steps and whether each is done). The first start takes a minute or two.
4. **They** open `http://<host>:8123` and finish Home Assistant's first-run onboarding: their owner
   account, location, units. You never create the account and never see its password.
5. **They** create a long-lived access token (profile → Security) and save it in a file outside every
   repository, `chmod 600` (the rules above). Then the scan (step 2) — it finds nothing yet, which is
   right — and integrations (step 3), where Home Assistant's discoveries now show up.

The container is named `homeassistant`: that is the target's `container` in step 6.

## 1.2 Home Assistant OS (only when they run it)

Settings → System → Repairs → ⋮ → System information names the install type. What changes:

1. **Access.** Explain the app *Advanced SSH & Web Terminal* and its cost, as
   `<catalog>/docs/getting-started.md` ("Home Assistant OS") says them: Protection mode off means that
   whoever holds the SSH key controls the machine while the app runs. **They** decide, install it and
   change its settings; you never do. Key-only login, no port forwarding, *Start on boot* and
   *Watchdog* off. They start it before `check-target`, `snapshot` or `--plan`, stop it only after
   `verify` has passed, and start it again for a `rollback`. They connect once by hand to accept the host key.
2. **Interview.** Ask for the SSH login, the URL and the token file. There is no docker command,
   container name or config path.
3. **Section 6.** `init ... --target production --kind ssh-haos --host <user@host> --url <HA URL>
   --token-file <token file>`. `FAIL docker blocked by Protection mode`: step 1 again. Read
   `configuration.yaml` with
   `ssh <host> sudo -n docker exec homeassistant cat /config/configuration.yaml`.
   Use `--onboard haos` and record host-specific limitations in the private handoff.
4. **Section 7 is replaced.** `backup` is refused on Home Assistant OS. **They** turn on automatic
   backups with a copy off the machine (Settings → System → Backups). A fresh full backup exists
   before the first `--apply`: check it, do not assume it. The first component is one that lists
   `haos` under `host.installs` and serves what they want.
5. **Section 8** is the same. The target is tested in one home, with `weather` only: say so before
   they type yes, and after the first deploy run `verify`, `rollback` and `verify` again if they
   agree. When the component has notices, that last `verify` ends in `FAIL` with
   `producer-unavailable` and `index-differs` although the rollback is right: do not follow its
   "deploy" hint (`docs/getting-started.md`, section "Home Assistant OS").

## 2. Scan their hardware

Read every `components/*/component.yaml` (summary, devices, integrations with `setup`, `tested`,
`host.installs`) and `devices/*.yaml` (names, description, `tested.homes`, `tablet`).

```bash
uv run --project <catalog> domosenso recommend --catalog <catalog> --from-ha <HA URL> --token-file <token file> --json
```

The `scan` object says what their Home Assistant has and how it matched:

- `found` (`{token: {count, via, devices}}`): matched for certain, already counted. Show each with
  their own device names (`scan.devices[i].name_by_user` or `name`, manufacturer, model), e.g.
  "5 × TP-Link T315 (Living room, …) → tapo-t315".
- `maybe`: a likely match, not counted. Ask about each token, one question at a time, naming the
  devices ("Is the Lenovo tablet the wall tablet?", "Which of these players should the tablet show?").
- `unmatched` (`{integration: [device indexes]}`): devices no rule knows. Mention the integrations
  that might matter for what they want; skip the rest (bulbs, phones, network clients).

The scan holds their device names: show it in the conversation, never write it into the catalog
checkout, a pull request or an issue. A `FAIL` (URL, token): fix it with them before going on.

## 3. Integrations: discovered and not discovered

```bash
uv run --project <catalog> domosenso discover --catalog <catalog> --from-ha <HA URL> --token-file <token file> --json
```

Lines: `discovered <domain> <n> via <source>` (found on the network, waiting in Settings → Devices &
services → Discovered), `ignored <domain> <n>` (discoveries they dismissed), `configured <domain> <n>`,
`failing <domain> <n> <state>` (set up but not working), `catalog <domain> <components>` (a catalog
component uses it). `data.flows[].title_placeholders` names the devices (and sometimes addresses):
show them in the conversation only.

1. Show each `discovered` domain with its devices, each `failing` entry, and the `catalog` links that
   matter for what they want.
2. Ask which brands and services they use that Home Assistant cannot discover (vendor clouds, a heat
   pump, a car, an energy tariff, a vacuum). Propose integration domains **as your suggestion**, then
   check them all at once:
   `domosenso discover ... --domain <d1> <d2> ...` → `integration <d> <iot_class> <type> config-flow
   yes|no` (Home Assistant has it; `local_*` works without the vendor's cloud) or `absent <d>` (a HACS
   integration not installed, or a wrong name). Present only checked domains, each with its
   `documentation` link from `data.manifests`.
3. **They add integrations in the UI** (Discovered → Add, or Add integration); you do not submit
   config flows. Most ask for an account, a pairing code or a button press.
4. Limits to say once: discovery sees only what reaches the container (host networking); Bluetooth
   needs an adapter or ESPHome proxies; cloud-only integrations are never discovered.
5. After they add some, run step 2 again so the new devices count.

### 3.0 The areas

The rooms have to exist as Home Assistant areas (Settings → Areas, labels & zones), on floors when the
home has several: Pocket and the floor plan read them, nothing else lists rooms. Create them with the
owner in Home Assistant's UI (their typed yes for each write if you do it through the API). Once
components that read areas are added (`uses_home`: Pocket, climate-air), run the skill `set-up-areas`;
with no sensors yet it only asks each area's type.

### 3.1 The floor plan (optional)

Offer it once, after the integrations: a plan of the home with the sensors and plants where they
stand, drawn by the `floorplan` component's card in Home Assistant (SPEC-028). It needs their
architect's plan, a photo of a drawing or an SVG, and the rooms existing as areas (or their yes to
create them). Skip it if they have no drawing or do not want it; it can be done later.

This step writes to their Home Assistant before section 8 (the floorplan component's deploy, new
areas, `floorplan push --apply`): an explicit exception to stopping at the plan, and only on their
typed yes for each write. Without that yes, it ends at the `--plan` lines like the rest of the skill.

1. Say what it costs: an hour of dragging sensors in Home Assistant. The drawing stays in their
   home repository and never goes to Home Assistant.
2. The component and the repository exist only after sections 6 and 7, so do this step then: add
   `floorplan@<newest version>` like `backup` (`add`, `render`, `deploy --plan`, and `--apply` only
   on their typed yes), then run the skill `floorplan-from-image` and follow it. It asks for the
   image, traces the rooms, asks one known length for the scale, matches the rooms to areas, and
   stops at `domosenso floorplan push <target> --plan` until they type yes.
3. Their household (room names, the drawing, the areas) stays in their repository, as everywhere
   in this skill.

## 4. Recommend components and hardware

Run again with what they confirmed and what Home Assistant does not know yet (a tablet not set up,
awnings with no controller) as `--have`, without `--json` unless you need it:

```bash
uv run --project <catalog> domosenso recommend --catalog <catalog> --from-ha <HA URL> --token-file <token file> --have <confirmed maybes, device ids and kinds>
```

Without a running Home Assistant, the same command without `--from-ha`/`--token-file`, with
everything as `--have`.

Lines: `fits <id>@<version> tested-homes <n|unknown>`, `missing <id>@<version> tested-homes … needs <k>`
with a `needs <id>@<version> <kind> [<device ids>]` per missing device, `optional <id>@<version>
<feature> <kind> have|lacks [<device ids>]`, `describes <id>@<version>`, `unknown <token> [did-you-mean <ids>]` (a
`--have` value no manifest names: pass the catalog's device ids from `devices/*.yaml`, such as
`tapo-t315`, not a description such as `tapo-sensor`; take the suggestion or ask, then run again).

Present, in this order:

- the components that fit and serve what they want, each with "tested in N homes" as printed
  (`unknown`: the manifest does not record it), the integrations a human sets up for it (`core`,
  `hacs` named as such, the `setup` text), and any `note` / `via` in its requirements (the Tapo
  sensors report through a Tapo hub, for example);
- **hardware to buy**, per wish that no fitting component covers: each `needs` device with its
  `devices/<id>.yaml` name and description and "tested in N homes" (`tested.homes` of the device file;
  `--json` gives it as `needs[].tested_homes`; absent = unknown). For a kind with no recommended
  device, say plainly: "the catalog names no tested model for <kind>". `optional ... lacks` lines are
  "would add <feature>". Never order or buy anything;
- a sound sensor or an `m5stack-atom-echos3r` token: name `audio-sensor` (level and spectrum per room;
  with the Ramka its music visual);
- a home with media players and lights whose owner wants something in the hand (the sofa, a
  bedside table) rather than a phone or the wall tablet: name `knob`, a handheld round knob with a
  touch screen (Guition JC3636K718C, sold as a "1.85-inch knob screen", ESP32-S3; `--have
  guition-jc3636k718c` once they own one). Turning sets the volume or the brightness without
  looking; a hold opens a menu of Rooms, Climate & air, Media and Lights; a swipe up runs their own
  quick actions. Say what it takes: the board replaced by the catalog's firmware (a factory backup
  first, two USB flashes, then over the air), the HACS integration `domosenso_knob`, a charger or
  stand (Wi-Fi is always on, a battery lasts hours), and that it is tested on one unit so far. It
  works better with the home inputs' rooms (each room's player), and Climate & air shows levels
  only with `climate-air`'s thresholds;
- `describes` components install nothing (they say what the Ramka reads);
- where each part of a chosen component runs, from the table "What runs where" in
  `<catalog>/docs/getting-started.md`: inside Home Assistant, as a container next to it, on their
  computer (the ESPHome CLI: there is no ESPHome container or dashboard), or as firmware on a
  device. Owners coming from Home Assistant OS look for an add-on and find none. The skill
  `add-component` installs each of them later, one component at a time.

Confirm which components they want. Offer the optional `backup` example only for a
compatible Container installation, with the owner's agreement.

## 5. The Ramka and its tablet (only if they want the wall tablet)

For NG use [set-up-ramka-ng](../set-up-ramka-ng/SKILL.md) and check existing registered
pages and variants. For native Frame use the Frame guide. The following example describes
the original Companion setup only.

**Companion example.** A wall tablet showing Home Assistant full-screen through the Companion app. A radar
next to it (`hlk-ld2410c` on a `bermuda-presence` node) wakes the screen when someone is in the
room; with nobody there for `off_delay_s` (300 s by default) the screen goes off. Brightness follows
the tablet's light sensor. Modes: `off`, `ambient`, `controls`, `calendar`.

- ambient: a rotation of the pages the home has — climate 30 s, air 15 s, plants 20 s, five photos
  of 10 s, status 15 s (130 s with all five); while the music player plays, it shows what is playing
  instead (a swipe switches);
- controls: a hand near the screen (100 cm for 1 s) or a tap — music, awnings, lights;
- calendar: a button on the controls opens the agenda.

**Companion page examples.** Confirm the actual release's input schema, pages and configured rotation.
Use the owner's goal to choose pages with real data.

| page | needs |
|---|---|
| climate | temperature (and humidity) sensors per room (`climate-air`); the `weather` entity is required anyway |
| air | an air-quality sensor (`ruuvi-air` recommended) |
| plants | plant sensors (`plants`, `mi-flora`) |
| photos | a folder under `/config/www` (`photo_dir`) with one subfolder per event (its name is the caption; how the draw works and who can open the files: `components/ramka/PHOTOS.md`); an empty folder skips the page |
| status | awnings, contacts, power, locks — all optional; `status_page: false` drops the page (0.3.0), for a home whose controls screen already shows what it would |
| now playing, controls | a `media_player` meeting the Ramka's `media_player_contract`; covers and lights optional |
| calendar | a `calendar` entity — required |

**Which tablet.** Stop at the first that answers:

1. The scan: a `found` tablet device id (e.g. `tcl-9469x`) is a tested model — read its device file's
   `tablet` profile; a `maybe android-tablet` is a Companion app device they confirm. The device gives
   `manufacturer`, `model` and `sw_version` (on Android the API level: 35 = Android 15, 36 = Android 16).
2. Not in Home Assistant yet: they name it; tell them what the catalog knows of it (usually nothing)
   and what to check once it is set up.

**Its setup**, measured where you can, asked where you cannot (read-only except the probe; the slug is the part
after `notify.mobile_app_` of its notify action):

| what | how |
|---|---|
| notify action `notify.mobile_app_<slug>` | `GET /api/services`, domain `notify` |
| Companion sensors the Ramka reads: `sensor.<slug>_light_sensor`, `_battery_level`, `_app_importance`, `_charger_type`, `_battery_temperature`, `binary_sensor.<slug>_is_charging` | each present in `GET /api/states` (a disabled one is absent): a missing one they enable in the app's sensor settings |
| charge limit | `GET /api/history/period/<3 days ago, ISO>?filter_entity_id=sensor.<slug>_battery_level,binary_sensor.<slug>_is_charging&minimal_response&no_attributes`: the highest level while charging; near 100 % means no limit — suggest the tablet's battery-protection setting or a smart-plug schedule |
| Companion app version | ask (app → Settings → About); 2026.6.5 can get stuck awake (ramka README), 2026.8.4 or newer is better |
| kiosk: a Home Assistant user of its own, `kiosk-mode` (HACS) or Android screen pinning | ask |
| permissions: *Modify system settings*, *Display over other apps*, lock screen None, the app's *Keep screen on* **off** | ask, as a checklist |
| screen: CSS width × height, pixel ratio, WebView version, JSON modules | the probe (below); a tested model's device file says what to expect |
| mounting: wall or stand, room, height, where the radar goes | ask |

**The probe** (after `init`, step 6, because it needs the `production` target; it writes to their
Home Assistant, so ask first and say it adds one logbook line):

```bash
domosenso probe production --install     # copies the probe card, adds a resource and the dashboard domosenso-probe
domosenso probe production --read        # waits up to 300 s; run it, then have them open the page
```

They open `<HA URL>/domosenso-probe/0` in the tablet's Companion app, signed in as the tablet's own
user, in the orientation it will hang. `--install` may print `warning /local/ is not served ...`:
Home Assistant needs a restart first (their yes). `--read` prints `probe viewport <w>x<h> dpr <r>
screen ... webview <major> json-modules yes|no dvh yes|no user admin|non-admin`. Read it against
what the Ramka needs: its one tested layout fits 1024–1280 × 720–800 CSS px (ramka 0.2.0: put the
viewport into the `screen` input; rendering fails for a size no tested layout fits — a new layout is
catalog work, tested on staging at that size first); `webview` below 123 or `json-modules no` means the cards will not load (the
Android System WebView needs an update, which old Android versions no longer get); `user admin`
means the tablet is signed in as an admin — suggest a user of its own.

Android System WebView is part of Android on every tablet with Google Play: nothing to install, and
Play updates it in the background. Say so before the owner searches the store, where WebView Dev,
Beta and Canary show an *Install* button: they are test channels and do not belong on a wall
tablet. When `webview` is below 123, the fix is *Update* on the stable *Android System WebView* page
in Play (it shows *Update* or *Open*, never *Install*). Then always:

```bash
domosenso probe production --remove
```

Write the profile into the home repository only (a comment block in `domosenso/ramka.inputs.yaml`
when the Ramka is added), never into the catalog. A tablet model the catalog does not know can become
a device file through a pull request they agree to — model facts only.

## 6. Start the home repository

Only for a new project. Follow the [linked worktree procedure](../../../docs/HOME_ONBOARDING.md#prepare-a-new-local-project).
Use a stable catalog source and explicit unused id. The agent prepares the local repository and
empty named worktree after owner approval. For offline setup run

```bash
uv run --project <catalog> domosenso --home <worktree> init --catalog <source> --id <id> --onboard <profile> [--backup <copy>]
```

Offline setup stops at handoff, status and a proposed plan. Leave targets empty. Never copy a
backup or its registry, credentials, scripts or raw report into Git. For a live Container target
with confirmed settings use the following instead. For HAOS use the flags in section 1.2.

```bash
uv run --project <catalog> domosenso --home <worktree> init --catalog <source> --id <id> --onboard container \
  --target production --host <user@host> --docker '<docker command>' --container <container> \
  --config <config path on the host> --url <HA URL> --token-file <token file>
```

For the remainder of this skill, <home> means the owned home worktree.

1. **Target.** `init` wrote the `production` target from the interview answers (the URL
   normalised) and tested it; both files stay when a check fails. No staging target unless they
   have one.
2. **Check it, read-only.** Act on the lines `init` printed; after each correction in
   `domosenso.yaml` run `domosenso check-target production` until it ends `ok`:
   - `FAIL docker needs a password` or `FAIL docker socket permission denied`: the line
     `sudoers <rule>` is the rule for their host and `docker: <value>` the value for the `docker`
     field. They add the rule themselves, in a file under `/etc/sudoers.d/` edited with
     `visudo -f` (or put their login in the host's docker group instead: their decision, on their
     host); you write the `docker` field. `FAIL docker is not on PATH`: write the `docker:` line's
     value.
   - `FAIL api: ...`: the URL or the token file; `FAIL ssh: ...`: the login or its key;
     `FAIL config: ...`: the config path. Ask for that answer again; stop until it works.
   - `ssh <host> <docker> ps --format '{{.Names}}'` lists the container named in the target.
   - `domosenso snapshot production --out .domosenso/snap/before-onboarding.json` ends in `ok`
     (URL and token work). The file is not committed; it holds the HA version, entities,
     automations, config entries and resources — use it below instead of further API calls.
3. **Agent instructions.** Init created local instructions and shared skills. Check both client
   links. Complete docs/HOME.md in the owner's language with client, date, decisions and unknowns.
4. **configuration.yaml.** Inspect the current configuration privately. Prepare reviewed
   configuration only for managed deployments. Preserve includes, local work and secret references.
   Check the packages layout before adding packages. Reconcile differing layouts explicitly.
5. **Privacy.** Check ignored files and the staged diff. Never commit secrets, raw HA copies
   or snapshots. Save the reviewed project locally. For local-only projects follow the
   handoff in the guide. Skip GitHub when the owner chose local work.
6. **GitHub, private?** Ask: "Keep this home's configuration in a private GitHub repository?
   **yes** · later · no". Pushing is a write outside this machine: only on a typed yes.
   - `gh auth status`; if it is not logged in, **they** run `gh auth login`.
   - Before the first push, `git -C <home> ls-files` and `git -C <home> status --ignored --short`.
     Refuse and stop if a tracked path is `secrets.yaml`, a `.storage/` file, `home-assistant_v2.db*`,
     anything under `.domosenso/` or `staging/.data*/`, or has `token` in its name; untrack it
     (`git rm --cached`) and commit before asking again.
   - `gh repo create <owner>/<home name> --private --source <home> --remote origin --push`.
     Never public: the repository names rooms, devices and entity ids. If they want a public one,
     stop and ask why.
   - Done when `git -C <home> remote -v` shows `origin`. From now on every change in the home goes on
     a branch, pushed with a pull request that they merge (the home's AGENTS.md).
   - Create each work branch without an upstream: `git -C <home> switch -c <branch> --no-track`. A
     branch that tracks `origin/master` sends a plain `git push` to `master`. Before its first push,
     `git -C <home> rev-parse --abbrev-ref <branch>@{upstream}` must fail with `no upstream
     configured`; if it names a branch, `git -C <home> branch --unset-upstream <branch>`. Push with
     `git -C <home> push -u origin <branch>`.
   On "later" or "no", go on; the home stays on this machine.

## 7. First component

Prefer the owner's goal. Check existing HA features and backups first. Use the selected release's
manifest and setup guide. The following is an optional Container-only backup example for a home
that needs it. Before adding it:

- its provided ids (`sensor.newest_backup_age`, `sensor.backup_count`, `sensor.backup_folder_size`,
  `shell_command.prune_old_backups`, `automation.nightly_home_assistant_backup`,
  `automation.alert_when_backups_stop`) must not exist in the snapshot already; if one does, stop
  and explain;
- Home Assistant's own automatic backup schedule must be off (Settings → System → Backups); the
  component replaces it. They turn it off; you do not.

```bash
uv run --project <catalog> domosenso --home <home> add backup@<newest version>
```

Fill `domosenso/backup.inputs.yaml`. `add` writes required inputs with the catalog's fictional
example (`notify: notify.mobile_app_alex_phone`) and optional ones commented out with their
default; replace every example:

- `notify`: list the notify actions read-only,
  `curl -sf -H "Authorization: Bearer $(cat <token file>)" <url>/api/services`, domain `notify`,
  `mobile_app_*` first; let them pick whose phone hears that backups stopped;
- the rest keeps its default unless they want otherwise (`time` 03:30:00, `keep_daily` 7,
  `keep_weekly` 4, `catch_up_hours` 20, `stale_hours` 30).

Show each value and where it came from. Then `domosenso render`, `domosenso status` (no
`unclassified` line; `configuration.yaml` is `unmanaged` by design), commit.

## 8. Stop at the plan

```bash
uv run --project <catalog> domosenso --home <home> deploy production --plan
```

Explain every line:

- `add <path>` / `change <path>`: files the deploy writes (`packages/backup.yaml`, the shell
  script, `configuration.yaml` when the packages line was added); `keep <path>`: equal already;
- `orphan <path>`: a file on their HA that matches a `local:` glob but this repository does not
  know. It blocks `--apply` until settled: bring it into the repository, list it under
  `unmanaged_on_target`, or delete it with `--remove-orphans <path>` (deleting is their decision).
  With no `local:` globs, onboarding has none;
- `resource unwanted <url>`: a Lovelace resource of theirs that the home does not list; harmless,
  nothing deletes it unless `--prune-resources` is given (never at onboarding);
- `restart: yes`: Home Assistant restarts (a minute or two); `hash <h>`: the plan's identity.

What `--apply` does: backs up every file it replaces, copies, runs `check_config` on their HA,
restarts, and puts the backup back by itself if `check_config` fails; `domosenso rollback
production` restores the last deploy later.

Then ask whether to apply. Only after they type yes in this session:

```bash
domosenso snapshot production --out .domosenso/snap/before-backup.json
domosenso deploy production --apply --confirm <hash>
domosenso verify production --baseline .domosenso/snap/before-backup.json
```

`verify` waits for the restart itself (`wait running <seconds>`, `settled <n> after <seconds>`): run
it once, with no wait loop of your own. It ends in `verified`: everything loaded before is still
loaded, nothing that had a value went unavailable, no new configuration error in the log. The next morning, `verify ... --day-after`
and `sensor.newest_backup_age` below 24 show the first nightly backup ran.

## 9. The history from before

A component that gives a reading a new id would leave its charts empty before today. Always offer the owner to
bring the old history along, once the components are deployed and the next full hour has passed:

1. `domosenso history production --plan` lists each new sensor, the reading it replaces and since when.
2. A cost, or another figure with no history of its own, can be worked out from what is there:
   `--cost <cost sensor>=<energy counter> --prices <file>` with the tariff's prices of the past.
3. Show the plan. After a fresh backup and the owner's yes, run it with `--apply --confirm <hash>`: it writes to
   Home Assistant's statistics and has no undo but the backup.

## Release limits

Check release tags, integration and device manifests, install types and evidence at the selected
revision. Disclose unverified host and client combinations. A successful local preview cannot
establish hardware or production behavior.

## After onboarding

Their home repository's `AGENTS.md` takes over: open the agent in the home repository for
everyday work. A next component: the skill `add-component`, which takes it from `add` through its
integrations, containers, ESPHome device files and firmware to `verify`. A fix to a component goes
to the catalog as a pull request (spec first for anything new), without their household in it.


## Local staging before adoption

The onboarding command installs these files. For an existing home or an upgrade use the framework's `tools/install-home-workflow.py --home <home-worktree>`
to install `check-home-upgrades` and `stage-home-update` for Codex and Claude. Follow
`docs/HOME_STAGING.md` for prerequisites, an isolated local HA and a generated staging target. Preserve existing home
instructions and targets; a bootstrap is not a component acceptance test or production consent.
