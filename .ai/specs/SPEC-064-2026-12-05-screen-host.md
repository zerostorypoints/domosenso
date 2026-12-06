# SPEC-064: screen-host, a touch screen on a Linux PC switched by Home Assistant

Status: approved 2026-12-05 by the maintainer, with the name `screen-host` (open question 1). Source: a maintainer's home built and ran it on 2026-12-05 (a NUC on
Debian 13 with a 12.3" 1920×720 USB-C touch bar); this spec moves that work into the catalog as the
component `screen-host`. Related: SPEC-063 "music bar" (open PR), whose 12" `bar-1920x720` class names exactly
this host ("a NUC running Linux … Chromium in kiosk mode") and leaves "a hook on the NUC to switch
the panel off (DPMS) … a small agent" open for the home. This component is that hook and the
kiosk around it.

## Goal

A home gets a **screen device**: a small Linux PC with an attached touch screen that shows one
app full screen, whose screen power Home Assistant switches, and which tells Home Assistant that
it is alive. It is the **device layer only**: what the screen shows (a Ramka view, the music bar's
web view, a photo frame, any URL or app) is one setting, and when it wakes or sleeps is decided by
whatever writes its helper (an automation, the music bar's runtime, the Ramka).

Placement test (`docs/PRINCIPLES.md`): Home Assistant has no equivalent for a Linux host's screen
(browser-control integrations such as Browser Mod control a page, not the panel's power, and need
HACS); a second home needs it (SPEC-063's 12" class is a second home's request) → **a component**.

## Devices

| role | required | tested | assumed |
|---|---|---|---|
| host | an x86-64 PC with Debian 13 (or a distribution with cage, Chromium, wlr-randr, python3-websockets, python3-evdev), wired network, passwordless `sudo` for setup | Intel NUC10i7FNH, Debian 13.8, kernel 6.12 | a Raspberry Pi 4/5 on Raspberry Pi OS (Debian 13 based) works unchanged — inference, untested |
| screen | any HDMI/DisplayPort/USB-C display that honours DPMS off | 12.3" IPS 1920×720 bar, USB-C (DP alt mode), EDID `12.3FHD` | other sizes: the kiosk fills the first connected output |
| touch | optional, USB HID multitouch (`BTN_TOUCH`, `ABS_MT_*`) | `wch.cn TouchScreen` 27c0:0859 | none: a view-only screen |

The tested hardware is listed in the component's README; a `devices/` entry (with its match rules)
is left for later, since `screen-host` recommends no device.

Findings on the tested screen, recorded in the README:

- it senses **no touch while its output is off** (55 s of taps, no input events): a tap cannot
  wake it, waking comes from HA;
- **no software dimming**: power is on or off; a dim state is an overlay in the page (as SPEC-063
  does for browser screens);
- cage 0.2.0 has no output power management (`wlopm` fails); `wlr-randr --off/--on` gives DPMS
  off/on;
- the touch screen and USB keyboards announce a mouse, so cage draws a pointer; libinput must
  ignore non-touch mice (udev), a blank cursor theme alone does not hide it.

## Integrations

- Core only: `input_boolean`, `template` (trigger-based, `webhook` trigger), websocket API.
- A non-admin Home Assistant user for the screen and its long-lived token: **human** (Settings →
  People; the token is written on the host without passing through an agent session).
- On the host, as a service (see Artifacts): cage, Chromium, wlr-randr, Python 3 with Debian's
  `python3-websockets` and `python3-evdev`. Home Assistant refuses `subscribe_trigger` to non-admin
  users, so the agent uses `subscribe_entities`.

## Inputs

| name | type | default | example (demo home) |
|---|---|---|---|
| `prefix` | slug | `screen_host` | `living_room_screen` |
| `name` | string | `Screen` | `Living room screen` |
| `webhook_id` | string | — (required; any unguessable string, e.g. `<prefix>-<16 hex>`) | `living-room-screen-0123456789abcdef` |
| `test_page` | bool | `true` | `false` once a real page is set |

The PC's own settings are **not inputs** but the home's instance files on the PC, copied once by
`add` and edited there (implementation, 2026-12-05): `agent.conf` (`ha_url`, `entity`,
`webhook_id` — the same value as the input —, `touch_device`), `kiosk.env` (`KIOSK_URL`,
`KIOSK_CHROMIUM_FLAGS`, `KIOSK_APP`) and the restart timer (04:30). They describe one PC, and the
renderer writes only under the HA config directory.

## Provides

| entity | | meaning |
|---|---|---|
| `input_boolean.<prefix>` | **frozen** | screen power wanted (HA → device); no `initial:`, survives restarts |
| `sensor.<prefix>` | **stable** | `on` / `off` / `unknown`: the output as read on the host; attributes `output`, `agent`, `last_seen` |
| `binary_sensor.<prefix>_alive` | **stable** | a report within 3 minutes (heartbeat every 60 s) |
| `sensor.<prefix>_last_tap` | **additive-only** | timestamp of a tap while off (for screens that sense touch while off) |

The webhook payloads (`{"screen", "output", "agent"}`, `{"event": "tap"}`) are the device → HA
protocol, version 1, **stable**.

Consumes: nothing. A content layer (SPEC-063's web runtime, an automation) writes
`input_boolean.<prefix>`; for SPEC-063, its screen state `off` maps to the helper off, `dim` stays
an overlay in the page.

## Behaviour (as built and tested)

- The kiosk unit runs cage on tty1 as an unprivileged `kiosk` user with `kiosk-app`: Chromium on
  `KIOSK_URL`, or `KIOSK_APP` (`kiosk.env`). Restarted daily at 04:30 (the timer).
- The agent is bound to the kiosk unit. It keeps the last applied state on disk and applies it
  when the kiosk starts, before HA answers (a restart at night stays dark; about 1.5 s of light
  while cage starts). It follows the helper over the websocket (reconnect back-off 5 → 60 s; a
  missing or refused token logged once an hour, retried every 60 s). Every heartbeat reads the
  output and switches again when it differs from what is wanted (a failed switch, a replugged
  screen). A corrupt state file means on.
- Measured: off 0.22 s, on 0.27 s; reconnect 10 s after an HA restart; connected 8 s after boot.

## Artifacts and layers

| artifact | layer |
|---|---|
| `templates/package.yaml.j2` → `packages/screen_host.yaml` (helper, webhook sensors, alive) | managed |
| `templates/dashboard.lang.yaml.j2` → `dashboards/screen-host.<lang>.yaml` when `test_page` (fits 1920×720; flat grid) | managed |
| `host/` → the home's `services/screen-host/` (agent package, `kiosk-app`, systemd units and timer, udev rule, blank cursor theme, `install.sh`, `agent.conf.example`, `kiosk.env.example`) | instance, copied once by `add` |
| `README.md`: the setup procedure for an AI agent with the human steps marked, the limits, repairs | catalog |

**Schema (additive):** `artifacts.services` gains a third kind, `host`: `{name, kind: host, root,
install, setup}` — files installed on a separate Linux machine by its own `install.sh`, not on the
HA host. `domosenso status` lists it as `service … (manual)`;
`docs/COMPATIBILITY.md` gets the row (ADDITIVE-ONLY).

## Compatibility

New component; no existing home changes. A home that ran the prototype as a local package moves to the managed one by
setting `prefix` and `webhook_id` to what it used, so the entity ids and unique ids
(`<prefix>_reported`, `<prefix>_last_tap`, `<prefix>_alive`) and their history stay. `UPGRADE.md` starts at 0.1.0.

## Tests

- pytest for the agent (32 tests today: state, output parsing from a recorded `wlr-randr` listing,
  payloads, tap limiter, the websocket loop against a fake HA that refuses `subscribe_trigger`,
  reconnect, bad/missing token, missing entity, missing touch device, heartbeat correction, blank
  cursor theme).
- `catalog_check` (manifest, inputs, privacy), `ha-check` on the rendered package and test page.
- Host acceptance in a home (README checklist): helper off/on within 2 s, HA restart, the daily
  restart stays dark, reboot, no pointer, the page fits, taps land.

## Out of scope

What is shown and when (wake/sleep rules), dimming, audio visualisations and statistics, a
Raspberry Pi image, remote management beyond SSH, Wayland compositors other than cage.

## Open questions

1. ~~Name~~: **`screen-host`** (decided at approval, 2026-12-05): host-neutral, the component is
   not NUC-specific. A home keeps its own entity ids through `prefix`.
2. Service kind name `host` (proposed) — or reuse `container` with a flag? A separate kind is
   clearer for `status` and `add`.
3. ~~Dimming through DDC/CI~~: in Amendment 1 (`input_number.<prefix>_brightness`), tested on the
   12.3" bar.
4. SPEC-063's web runtime could write `input_boolean.<prefix>` directly for `off`; to be agreed
   with that spec's author.

## Amendment 1 (2026-12-05): the content list (SPEC-065), screen-host 0.2.0

Approved with SPEC-065 ("screen-host: the option list as above; its agent opens the chosen path in
the running browser through Chromium's DevTools endpoint on localhost (no restart, no file written),
and falls back to `KIOSK_URL` when the content goes"). As built:

**Home Assistant side** (the package):

| entity | | |
|---|---|---|
| `input_select.<prefix>_content` | stable | **None** plus the label of every content (`sensor.*` with `screen_content: 1` and a `path`), sorted, first label wins on a duplicate |
| `sensor.<prefix>_content_path` | stable | the chosen content's `path`; `none` for None or a content that went |
| `sensor.<prefix>_contents` | additive-only | how many contents; attribute `contents`: `label`, `path`, `component`, `entity_id` each |
| `input_text.<prefix>_content_choice` | internal | the last choice, so a restart keeps it (an `input_select`'s options come back from YAML as None only) |

An automation fills the options on start and whenever `sensor.<prefix>_contents` changes, and
selects the remembered choice again. A chosen content that is gone stays in the list, so its choice
is not lost while Home Assistant reloads templates; the screen meanwhile shows its own page. A
choice made in the list (a person, a script) is remembered. A `screen_content` above 1 is not
listed (SPEC-065: a screen refuses a version it does not know).

**The PC side:** the kiosk's Chromium listens for DevTools on `127.0.0.1:<KIOSK_DEVTOOLS_PORT>`
(default 9222, never on the network). The agent follows `sensor.<prefix>_content_path` next to the
power helper (one `subscribe_entities`, both ids) and:

- a path: opens `<page_base><path>` in the page target (`page_base` in `agent.conf`, default
  `ha_url`), unless the page is already inside that path (a person tapping to another view of the
  same dashboard stays there);
- `none` after a content: opens `KIOSK_URL` (read from `kiosk.env`) once; `none` from the start
  changes nothing;
- every heartbeat: opens the chosen path again when the browser shows something else outside it
  (a kiosk restart, a crash);
- reports `content` (the path shown, or none) in its heartbeat, as an attribute of `sensor.<prefix>`.

With `KIOSK_APP` (no browser) the endpoint is absent: the agent logs it once an hour and leaves the
screen alone. Debian's Chromium 156 serves DevTools on the default profile (checked on the tested
NUC), so the kiosk keeps its login. Any process on the PC can drive the browser through the port;
the PC runs nothing else by design.

**Brightness** (the maintainer's request, 2026-12-05, from the prototype that ran it): the screen's
own backlight over DDC/CI, so a bright panel can be turned down from the sofa.

| entity | | |
|---|---|---|
| `input_number.<prefix>_brightness` | stable | 0–100 %, step 5; no initial (restored) |

The agent follows it (a third id in the same `subscribe_entities`, when `brightness_entity` is set in
`agent.conf`) and runs `ddcutil --noverify setvcp 10 <level>` (VCP 0x10, luminance) on a change; a
failed write is tried again at the next heartbeat, an unchanged level is not written again. The
heartbeat reports `brightness` (the level last written, or none). `install.sh` installs `ddcutil`
(Debian's package loads `i2c-dev` and gives the group `i2c` the bus) and adds `kiosk` to `i2c`.
A screen without DDC/CI keeps its own brightness: leave `brightness_entity` empty (each refused
write is logged, at every heartbeat).
Tested on the 12.3" bar through the prototype: VCP 0x10 0–100 changes the backlight.

Tests: the brightness level from the helper's state and the ddcutil call (a fake runner); the
decision (`browser.target_url`) for every case above; a fake DevTools endpoint (HTTP
`/json/list` and the page's websocket) for `Page.navigate`; the fake HA with two entities.

## Amendment 2 (2026-12-06): the room's sensors, chosen in Home Assistant (screen-host 0.3.0)

A panel like the 12.3" bar has no presence or light sensor of its own; the room has them (a radar,
a tablet's light sensor). They belong to the device, not to what it shows, and a person picks them
in Home Assistant, not in an inputs file: nothing is guessed.

- `input_select.<prefix>_presence`: "No sensor", or one of the home's binary sensors with device class
  presence, occupancy or motion; `input_select.<prefix>_light`: "No sensor", or one of its illuminance
  sensors. The options are filled at start and every 10 minutes; the choice is kept in
  `input_text.<prefix>_presence_choice` / `_light_choice` across restarts (as the content list does).
  "No sensor" by default ("None" would reach an action as no value).
- `input_boolean.<prefix>_follow_presence`: the switch goes off after
  `input_number.<prefix>_presence_off_min` minutes of the chosen sensor off, on when it turns on.
- `input_boolean.<prefix>_auto_brightness`: every minute, the brightness helper from the chosen
  light sensor on a log scale between `<prefix>_brightness_dark` (0 lx) and `<prefix>_brightness_day`
  (300 lx and more), only in steps of 5 % (DDC/CI writes are slow).
- The device's settings: a second view of the screen-host dashboard (`/<url>/settings`), for a
  phone: power, content, brightness, the two sensors and their switches, alive.

Tests: the package renders and passes `ha-check`; the automations' behaviour is checked on the
real screen.
