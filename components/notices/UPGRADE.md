# notices: upgrade notes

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
