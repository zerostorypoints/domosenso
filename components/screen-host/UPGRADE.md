# screen-host upgrade notes

## Unreleased: the frame watchdog

The agent restarts the kiosk when the lit page draws no frame on two heartbeats in a row (README,
"The frame watchdog"): cage can stop presenting after a failed DRM commit and freeze the picture
while everything else looks healthy. On by default, needs the DevTools port (0.2.0's kiosk opens it).
On the PC: copy `services/screen-host` again and run `sudo ./install.sh` (`agent.conf` and
`kiosk.env` are kept); `frame_watchdog = no` in `agent.conf` turns it off. Nothing changes in
Home Assistant.

## 0.3.0 — the room's sensors, chosen in Home Assistant

New (SPEC-064 Amendment 2): `input_select.<prefix>_presence` and `input_select.<prefix>_light` list
the home's presence, occupancy and motion sensors and its illuminance sensors; "No sensor" until a
person picks one. `input_boolean.<prefix>_follow_presence` turns the screen off after
`input_number.<prefix>_presence_off_min` minutes of an empty room and on when someone comes;
`input_boolean.<prefix>_auto_brightness` sets `input_number.<prefix>_brightness` from the light
sensor between `<prefix>_brightness_dark` and `<prefix>_brightness_day`. The dashboard gains a
settings view (`/<url>/settings`). Render and deploy; nothing changes on the PC. Set the off delay
and the two brightness levels once after the deploy (new helpers start empty), then pick the
sensors. A home that wired presence or light by hand for this screen removes that wiring.

## 0.2.0 — the content list, the brightness

New: `input_select.<prefix>_content`, `sensor.<prefix>_content_path`, `sensor.<prefix>_contents` and
`input_text.<prefix>_content_choice` (SPEC-064 Amendment 1): what the screen shows is chosen in Home
Assistant from every screen content (SPEC-065), such as media-screen or the Ramka. The heartbeat
carries `content`. New `input_number.<prefix>_brightness`: the screen's backlight over DDC/CI (the
heartbeat carries `brightness`). Render and deploy (the package gains an automation and helpers). On the PC: copy
`services/screen-host` again and run `sudo ./install.sh` (the kiosk opens DevTools on
`127.0.0.1:9222`; `agent.conf` and `kiosk.env` are kept), then add to `/etc/screen-host/agent.conf`
`content_entity = sensor.<prefix>_content_path`, `page_base = <the HA address in KIOSK_URL>` and
`brightness_entity = input_number.<prefix>_brightness` (for a screen with DDC/CI), and
`sudo systemctl restart screen-host-agent` (`install.sh` added `kiosk` to `i2c`: restart the agent
after it). Without `content_entity` and `brightness_entity` the PC behaves as in 0.1.0.

## 0.1.0

First release (SPEC-064). A home that ran a local prototype of this component keeps its entity ids
and history by setting `prefix` and `webhook_id` to what it used: the unique ids are
`<prefix>_reported`, `<prefix>_last_tap` and `<prefix>_alive`. Remove the local package in the same
deploy. On the PC, stop and remove the prototype's units before running `install.sh`, and move its
token to `/etc/screen-host/token`.
