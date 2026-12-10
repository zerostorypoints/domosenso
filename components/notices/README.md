# Notices hub

Implementation of SPEC-077 (`.ai/specs/SPEC-077-2026-12-10-notices-hub.md`); the notice and the
receipt are SPEC-076's. The hub keeps what people answered and what the home decided about each kind
of notice, so that every screen shows the same thing.

## Responding

A surface either calls `script.domosenso_notice_respond` or fires `domosenso_notice_response` itself
with a receipt (`id`, `revision`, `response`, `surface`, and `at`; `occurrence`, `value`, `until`,
`person` when they apply). The receipts sensor stores a payload only when `id` is a string,
`response` one of the receipt schema's values, `revision` an integer from 1, `surface` a string, and
an `until`, when there is one, a timestamp with an offset that is not in the past. Anything else is
dropped without a trace: check the event in Developer tools → Events when a response does not show.

A `surface`, `occurrence` or `value` that arrives as a number is stored as text: Home Assistant
turns a number given as text to the script into a number. An empty `occurrence`, `value` or `until`
is absent, and a stored receipt carries only the fields it has.

The script fills `revision` from the live notice in `sensor.domosenso_notices`, `surface` with
`script`, `at` with the current time and `person` with the `person.*` entity of the Home Assistant
user who called it. Without the live notice and without a given `revision` it fires nothing. The
optional fields a caller leaves out go out as `null`, which the hub treats as absent.

`script.domosenso_notice_set_policy` sets a kind's `attention` (the most it may ask for) and
`quiet_exempt`; only the fields given go into the event, and `null` returns a key to the kind's own.
A `mute` response silences the notice's kind the same way. A policy event clears the kind's strikes.

## Policy helpers

Quiet hours, their window and the daily cap on interrupts are helpers, seeded once from the inputs
and then tuned in Home Assistant. `script.domosenso_notices_reset_policy` seeds them again;
turning `input_boolean.domosenso_notices_seeded` off seeds them at the next start.

## Limits

A receipt takes about 250 bytes of attributes, so the default 200 receipts are about 50 kB and the
cap of 500 (`receipts_kept`) about 125 kB. The whole list is sent again with every response, to every
open dashboard and Frame, so keep `receipts_kept` no larger than the home needs.

The receipts and the policy live in the attributes of trigger-based template sensors, which Home
Assistant restores after a restart. They are not in the Recorder, so there is no history of them, and
a backup restored from before a response does not have it.
