# screen-host upgrade notes

## 0.1.0

First release (SPEC-064). A home that ran a local prototype of this component keeps its entity ids
and history by setting `prefix` and `webhook_id` to what it used: the unique ids are
`<prefix>_reported`, `<prefix>_last_tap` and `<prefix>_alive`. Remove the local package in the same
deploy. On the PC, stop and remove the prototype's units before running `install.sh`, and move its
token to `/etc/screen-host/token`.
