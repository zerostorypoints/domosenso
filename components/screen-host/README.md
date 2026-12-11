# screen-host — a touch screen on a Linux PC, switched by Home Assistant

The **device layer** of a screen (SPEC-064): a small PC with Debian 13 and an attached touch
screen shows **one app full screen**, by default Chromium on any page. Home Assistant **switches
the screen's power** and sees that the PC is alive.

It knows nothing about what is shown. A media dashboard, the Ramka's now-playing view, the music
bar's web view (SPEC-063, its 12" class) or a picture frame is a URL or an app in one settings file
on the PC. When the screen wakes or sleeps is decided by whatever writes `input_boolean.<prefix>`:
an automation, a presence sensor, the music bar's runtime.

## What it consists of

| part | where | does |
|---|---|---|
| `packages/screen_host.yaml` | Home Assistant, managed | the helper and what the PC reports (below) |
| `dashboards/screen-host.<lang>.yaml` | Home Assistant, managed, with `test_page` | a test page: clock, the switch, the PC's state, four touch corners; fits 1920×720 |
| `services/screen-host/` | the home, instance (copied once by `add`) | everything the PC runs, installed there by `sudo ./install.sh` |

On the PC:

| unit | does |
|---|---|
| `screen-host-kiosk.service` | [cage](https://github.com/cage-kiosk/cage) on tty1 as the unprivileged user `kiosk`, running `kiosk-app`: Chromium on `KIOSK_URL`, or any Wayland app in `KIOSK_APP` (`/etc/screen-host/kiosk.env`) |
| `screen-host-agent.service` | follows `input_boolean.<prefix>` over HA's websocket, switches the output with `wlr-randr`, reports to the webhook; starts, stops and restarts with the kiosk |
| `screen-host-restart.timer` | restarts the kiosk daily at 04:30 (browser updates, flat memory; edit the timer to move it) |
| `90-screen-host-no-pointer.rules` | libinput ignores every non-touch mouse, so no pointer is drawn |

## The contract in Home Assistant

| entity | | meaning |
|---|---|---|
| `input_boolean.<prefix>` | frozen | screen power wanted; no `initial:`, so it survives restarts |
| `sensor.<prefix>` | stable | `on` / `off` / `unknown`: the output as read on the PC; attributes `output`, `agent`, `last_seen` |
| `binary_sensor.<prefix>_alive` | stable | a report within 3 minutes (heartbeat every 60 s) |
| `sensor.<prefix>_last_tap` | additive-only | a tap while the screen is off, on screens that sense touch while off |
| `input_select.<prefix>_content` | stable | what the screen shows: **None** (the PC's own `KIOSK_URL`) or a content's label (below) |
| `sensor.<prefix>_content_path` | stable | the chosen content's path, `none` for None |
| `sensor.<prefix>_contents` | additive-only | how many contents; attribute `contents` (`label`, `path`, `component`, `entity_id`) |
| `input_text.<prefix>_content_choice` | internal | the last choice, selected again after a restart |
| `input_number.<prefix>_brightness` | stable | the screen's own backlight over DDC/CI, 0–100 % (below) |

The agent posts `{"screen": "on"|"off"|"unknown", "output": "<name>", "content": "<path>"|null, "brightness": <0-100>|null, "agent": "<version>"}` every
60 s and after every change, and `{"event": "tap"}` (at most one per 2 s) to the webhook
`webhook_id` (local network only). It keeps the last state it applied and applies it as soon as
the kiosk starts, before HA answers, so a restart at night stays dark (a moment of light while cage
starts). Every heartbeat reads the output and switches it again when it differs from what is
wanted (a failed switch, a replugged screen).

## Hardware

Tested (one home, 2026-12):

| part | value |
|---|---|
| PC | Intel NUC10i7FNH (i7-10710U, UHD 620), Debian 13.8, kernel 6.12; it also ran Roon Server |
| screen | 12.3" IPS bar, 1920×720, 500 nits, USB-C in (DP alt mode) with USB HID touch (`wch.cn TouchScreen`, 27c0:0859); one USB-C cable carries video, touch and power |

Any size works: the agent switches the first output cage has, the kiosk fills it, and the touch
device is one line in `agent.conf`. Assumed but untested: a Raspberry Pi 4/5 on Raspberry Pi OS
(Debian 13 based).

What the tested hardware showed:

- **No touch while off.** The screen senses no touch while its output is off (55 s of taps, no
  input events). A tap cannot wake it; waking comes from HA.
- **No software dimming.** Power is on or off (DPMS). A dim state is an overlay in the page, as
  SPEC-063 does for browser screens. DDC/CI (`ddcutil`) is untested.
- **cage 0.2.0 has no output power management**, so `wlopm` fails; `wlr-randr --output <name>
  --off/--on` works and the kernel shows DPMS `Off`.
- **A pointer appears** because touch screens and USB keyboards announce a mouse; an invisible
  cursor theme does not hide it, the udev rule does.
- **HA refuses `subscribe_trigger` to non-admin users**; the agent uses `subscribe_entities`.
- **Frozen picture.** cage 0.2.0 (wlroots 0.18) on Intel graphics now and then logs
  `connector DP-2: Atomic commit failed: Device or resource busy`. One such line is harmless; two
  together can leave cage presenting no frame again. The screen then keeps its last picture (a
  clock that stopped) while Chromium, the page and HA's connection all stay up, so the heartbeat
  still says `on`. The agent's frame watchdog catches it (below).

## Setup, for an AI agent

Written for a coding agent (Claude Code, Codex) working in the home's repository with a human next
to the screen. The agent does the steps marked **agent** over SSH and stops at every step marked
**human**. Writes to a production Home Assistant need the human's go-ahead each time.

1. **Agent: read the PC.** Ask for its SSH address; check that SSH works by key and that `sudo`
   needs no password (the human sets that up, or types each `sudo`). Read:
   - `cat /etc/debian_version`;
   - `for c in /sys/class/drm/card*-*; do echo $c $(cat $c/status) $(head -1 $c/modes); done`
     (the connected output and its native mode);
   - `ls /dev/input/by-id/`, and the touch interface's capabilities with `python3-evdev`: the one
     with `BTN_TOUCH` and `ABS_MT_*`.
2. **Agent: install.** `domosenso add screen-host@<version>` in the home has copied
   `services/screen-host/`. Then `scp -r services/screen-host <pc>:/tmp/` and
   `ssh <pc> 'cd /tmp/screen-host && sudo ./install.sh'`. It installs the packages, the `kiosk`
   user, the units, the udev rule and the cursor theme, takes over tty1 and starts the kiosk.
   Check: `systemctl is-active screen-host-kiosk` → `active`.
3. **Agent: prove the switch** before anything else:
   `sudo -u kiosk XDG_RUNTIME_DIR=/run/user/$(id -u kiosk) WAYLAND_DISPLAY=wayland-0 wlr-randr --output <output> --off`,
   then `cat /sys/class/drm/card*-<output>/dpms` → `Off`. **Human:** is the backlight dark? Then
   `--on`. If the screen stays lit, it does not honour DPMS: stop and report.
4. **Agent: settings on the PC.** `/etc/screen-host/agent.conf`: `ha_url`, `entity`
   (`input_boolean.<prefix>`), `webhook_id` (the input, exactly), `touch_device` (the `by-id` path
   from step 1), `content_entity` (`sensor.<prefix>_content_path`) and `page_base` (the HA address
   in `KIOSK_URL`) for the content list, `brightness_entity` (`input_number.<prefix>_brightness`)
   when the screen speaks DDC/CI. `/etc/screen-host/kiosk.env`: `KIOSK_URL`, or `KIOSK_APP`. Keep the home's copies
   in `services/screen-host/` in step.
5. **Agent: Home Assistant.** The inputs (`prefix`, `name`, `webhook_id`, `test_page`), `render`,
   register the test page under `lovelace: dashboards:` (yaml mode, e.g. url `screen-host-test`,
   hidden from the sidebar), `snapshot`, `deploy <target> --plan`, show the plan, deploy after the
   go-ahead. Check the webhook: a `curl` POST of `{"screen": "on"}` to `/api/webhook/<id>` →
   `sensor.<prefix>` is `on`.
6. **Human: a user and a token.** Settings → People: a user for the screen, not admin, local
   network only. Logged in as it: Profile → Security → a long-lived token. On the PC, so that the
   token never passes through the agent's session:
   `read -rs T && printf '%s' "$T" | sudo install -o kiosk -m 600 /dev/stdin /etc/screen-host/token && unset T`
7. **Human: log the kiosk in once** with a keyboard on the screen, when the page is a Home
   Assistant page; tick *Keep me logged in*.
8. **Agent: end to end.** `sudo systemctl restart screen-host-agent`; then, with the go-ahead for
   the helper writes: helper off → `dpms` `Off` within 2 s, on → `On`, `sensor.<prefix>` follows;
   `sudo systemctl start screen-host-restart.service` with the helper off stays dark; a reboot
   comes back by itself; `binary_sensor.<prefix>_alive` is on. **Human:** no pointer, the page
   fits, taps land where the finger is.

A new helper starts off, so the screen goes dark until something switches it on.

## Change what is shown

**From Home Assistant** (0.2.0, SPEC-064 Amendment 1): choose in `input_select.<prefix>_content`.
Its options are **None** and the label of every *content*: a sensor that follows SPEC-065's screen
content contract (`screen_content: 1`, `label`, `path`), such as `media-screen`'s
`sensor.<prefix>_screen_content` or the Ramka's. An automation in the package fills the list when HA
starts and whenever a content appears or goes; a chosen content that went stays in the list (the
screen shows its own page meanwhile), so a template reload does not lose the choice.

The agent opens `<page_base><path>` in the running Chromium through its DevTools endpoint on
`127.0.0.1:9222` (no restart, the login stays), and `KIOSK_URL` again when None is chosen after a
content. A person tapping to another view of the same dashboard stays there; anything else (a kiosk
restart, a crash) is corrected at the next heartbeat (60 s). It needs, in `agent.conf`:
`content_entity = sensor.<prefix>_content_path` and `page_base` (the HA address in `KIOSK_URL`, so
the browser's login applies; empty: `ha_url`). With `KIOSK_APP` there is no browser and the list
changes nothing. The DevTools port answers on localhost only; any process on the PC could drive the
browser through it, so the PC runs nothing else (`KIOSK_DEVTOOLS_PORT=0` in `kiosk.env` turns it off).

**Brightness** (0.2.0): `input_number.<prefix>_brightness` sets the screen's own backlight over
DDC/CI (`ddcutil setvcp 10`), so a bright panel goes down from the sofa. The agent writes a change at
once and tries a refused write again at every heartbeat; `sensor.<prefix>` reports the level last
written (`brightness`). It needs `brightness_entity = input_number.<prefix>_brightness` in
`agent.conf`; `install.sh` installs `ddcutil` and puts `kiosk` in the group `i2c`. A screen without
DDC/CI: leave `brightness_entity` empty. Test by hand: `sudo -u kiosk ddcutil getvcp 10`.

**On the PC:** edit `/etc/screen-host/kiosk.env` on the PC (`KIOSK_URL`, `KIOSK_CHROMIUM_FLAGS`, or `KIOSK_APP`),
then `sudo systemctl restart screen-host-kiosk`. A YAML dashboard in HA shows its changes after
that restart (Chromium reloads only then).

## The frame watchdog

At every heartbeat with the screen on, the agent asks the page through Chromium's DevTools how many
frames it drew in one second. On two heartbeats in a row with none, it closes Chromium; cage ends
with it and systemd starts the kiosk again (`Restart=always`), the agent with it. At most one such
restart per 10 minutes (`/var/lib/screen-host/watchdog-restart`), so a screen that cannot draw does
not restart forever. A dark screen and a `KIOSK_APP` without DevTools are not checked. The log says
`the page drew no frame ...`; `frame_watchdog = no` in `agent.conf` turns it off.

## Repairs at the PC

Ctrl+Alt+F2 opens a console login (tty1 is the kiosk; cage runs with `-s`). Logs:
`journalctl -u screen-host-kiosk -u screen-host-agent`. Reinstall: run `install.sh` again; it keeps
`agent.conf`, `kiosk.env` and the token.
