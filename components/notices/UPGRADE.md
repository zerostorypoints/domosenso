# notices: upgrade notes

## 0.4.0 (unreleased) · Reviewed conditions

Refresh the Hub package and the generated index, restart HA and reload Ramka
0.53.0. Existing receipts remain valid. Older displays can still show reviewed
conditions in their headers. Update Plants to 0.9.0 to enable Companion summaries.

## 0.3.0 (2026-12-18) · Notice centre

A guarded hide clears one routine condition on the screens of this Home Assistant.
It leaves strikes and notification schedules alone. The new sensor
`sensor.domosenso_notice_send` records the latest safe Plants send stage.
Keep this sensor in Recorder for history. Existing receipt and policy helpers stay in place.

Update Notices, Plants and Ramka together. Render the whole home to rebuild
the notice index and language files, deploy the generated packages and cards,
restart Home Assistant and refresh the dashboard. No new service to install.
Earlier sends cannot be reconstructed from the active notice list.

## 0.2.0 (2026-12-11): Show again, and an alarm acknowledged in two steps

- `script.domosenso_notice_respond` accepts `response: restore` (SPEC-083). It undoes the notice's
  earlier `dismiss` and `snooze` receipts: `hub.hidden` is false and `hub.hidden_until` null again. The
  strikes of the kind stay as they are.
- `sensor.domosenso_notices` gains the attribute `responses`, the list of response values the hub stores,
  `restore` among them. A surface reads it to know whether an older hub offers Show again.
- Each counted `acknowledge` lowers the notice by one level, from the lower of the kind's ceiling and the
  policy's override for the kind, never below `glance`: an `alarm` is an `interrupt` after one and
  a `glance` after two. Quiet hours and the daily cap act on the lowered level. Before, one
  acknowledgement went straight to `glance`.
- A producer's notice whose `id` the receipts would refuse (not the receipt schema's notice id, or
  longer than 200 characters) is dropped as `malformed` and listed in `dropped`. Before, the hub listed
  it and every answer to it was lost: a surface's buttons waited and timed out. The rule is held once
  in the package for both checks; the README says what an id must look like.

### What a home does

`update`. Check `dropped` of `sensor.domosenso_notices` once for `malformed` lines: a notice listed
there comes from a producer whose ids the hub now refuses (the catalog's producers make valid ids).

## 0.1.0 (development)

New opt-in component (SPEC-077), the notices hub: `packages/notices.yaml` with

- `sensor.domosenso_notices`: every producer's active notices after the home's policy and people's
  responses, each with a `hub` object, the notices it dropped and why, and the state of the index;
- `sensor.domosenso_notice_receipts`: the responses people gave (`domosenso_notice_response`), at most
  `receipts_kept`, with the strikes per kind and the `presented` count of the home's local date;
- `sensor.domosenso_notice_policy`: the per-kind overrides (`domosenso_notice_policy`, and a `mute`
  response);
- `script.domosenso_notice_respond` and `script.domosenso_notice_set_policy`, which fire those events;
- the policy helpers `input_boolean.domosenso_notices_quiet_hours`,
  `input_datetime.domosenso_notices_quiet_{from,until}` and
  `input_number.domosenso_notices_interrupts_per_day`, seeded once from the inputs, and
  `script.domosenso_notices_reset_policy`, which seeds them again.

The four sensors of the hub are excluded from the Recorder. No producer declares notices yet, so
`sensor.domosenso_notices` is `0` with an empty list.

### What a home does

- `domosenso add notices`; the inputs are optional.
- Do not create helpers, scripts or sensors with these ids by hand: the package's would collide.
