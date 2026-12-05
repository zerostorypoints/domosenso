# screen-host upgrade notes

## 0.2.0 — the content list

New: `input_select.<prefix>_content`, `sensor.<prefix>_content_path`, `sensor.<prefix>_contents` and
`input_text.<prefix>_content_choice` (SPEC-064 Amendment 1): what the screen shows is chosen in Home
Assistant from every screen content (SPEC-065), such as media-screen or the Ramka. The heartbeat
carries `content`. Render and deploy (the package gains an automation and helpers). On the PC: copy
`services/screen-host` again and run `sudo ./install.sh` (the kiosk opens DevTools on
`127.0.0.1:9222`; `agent.conf` and `kiosk.env` are kept), then add to `/etc/screen-host/agent.conf`
`content_entity = sensor.<prefix>_content_path` and `page_base = <the HA address in KIOSK_URL>`, and
`sudo systemctl restart screen-host-agent`. Without `content_entity` the PC behaves as in 0.1.0.

## 0.1.0

First release (SPEC-064). A home that ran a local prototype of this component keeps its entity ids
and history by setting `prefix` and `webhook_id` to what it used: the unique ids are
`<prefix>_reported`, `<prefix>_last_tap` and `<prefix>_alive`. Remove the local package in the same
deploy. On the PC, stop and remove the prototype's units before running `install.sh`, and move its
token to `/etc/screen-host/token`.
