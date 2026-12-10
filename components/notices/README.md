# Notices hub

Implementation of SPEC-077 (`.ai/specs/SPEC-077-2026-12-10-notices-hub.md`); the notice and the
receipt are SPEC-076's. The hub keeps what people answered and what the home decided about each kind
of notice, so that every screen shows the same thing.

## The home's notices

`sensor.domosenso_notices` is what a surface reads. Its state is the number of notices not hidden;
its attributes are `component: notices`, `notices`, `dropped` and `kinds_index`, the state of
`sensor.domosenso_notice_kinds`: a number (the count of kinds) when the index exists, the text
`unknown` or `unavailable` otherwise. It is a state-based template sensor: it renders again when the
index, a producer, the receipts, the policy or a policy helper changes, and every minute for expiry,
snoozes, staleness and quiet hours. Home Assistant renders the state and each attribute separately,
each with its own clock reading, so at a minute boundary the state can briefly disagree with
`notices` (a snooze that ended between the two renders) until the next render.

The producers are the entities the index lists under `producers`. Without an index the list is empty
and so is `dropped`. Each notice is the producer's notice unchanged, fields the hub does not know
included, plus `hub`, which replaces a `hub` the producer set:

| key | meaning |
|---|---|
| `attention` | what the notice may ask for now, after the policy below |
| `hidden` | dismissed, or snoozed and the snooze has not ended |
| `hidden_until` | the end of the snooze; `null` when the notice is not snoozed or is dismissed |
| `acknowledged` | someone acknowledged it |
| `stale` | its `time.stale_after` has passed |

A hidden notice stays in the list with `hidden: true`; a surface decides whether to show it.

`dropped` lists at most 20 lines `{id, producer, reason}`, in the order of the producers and their
notices:

| reason | when |
|---|---|
| `producer_unavailable` | the producer is `unavailable` or `unknown`, or its `notices` is not a list (`id: null`) |
| `malformed` | not a mapping or no string `id` (`id: null`); or `since` or `updated` not a timestamp with an offset, `revision` not a whole number from 1, or `occurrence` neither text, a number nor `null` (with the notice's `id`) |
| `version` | `notice` is not `1` |
| `unknown_kind` | the `kind` is not in the index, or the index names another component for it than the producer's (the producer's entity id is `sensor.<component, - as _>_notices`) |
| `unknown_value` | `class`, `status`, `severity`, `attention` or `certainty` outside its enumeration, or `class` not the kind's |

A notice that is `resolved`, `withdrawn` or `expired`, whose `time.expires` has passed, or whose
`time.stale_after` passed longer ago than the distance from `updated` to it, is removed without a
line; a `stale_after` before `updated` removes it at once. A `time.expires` or `time.stale_after`
that is not a timestamp with an offset counts as absent, and so does a `time` that is not a mapping.
Of two notices with one `id` the later `updated` wins, on a tie the higher `revision`. All times are
compared as moments.

Receipts count for a notice when they have its `id` and, when the notice has an `occurrence`, the
same `occurrence`; an `occurrence` that is a number is compared as its text, as receipts store it.
A `dismiss` hides it when its `at` is not before the notice's `since`, until the
notice starts again (a new `since`) or, with `realert: true`, is updated after the receipt. A
`snooze` hides it until its `until`. An `acknowledge` whose `at` is not before the notice's `since`
sets `acknowledged` and lowers `attention` to `glance` at most, an `alarm` included.

`hub.attention` is the lowest of the notice's `attention`, the kind's ceiling in the index, the
kind's `attention` in the policy sensor, `silent` when the kind's strikes have reached the `strikes`
input and the policy sets no `attention` for the kind, `glance` in quiet hours unless the policy
marks the kind `quiet_exempt`, and `glance` for an `interrupt` once today's `presented` count has
reached `input_number.domosenso_notices_interrupts_per_day` (a helper without a number sets no cap).
Quiet hours and the cap leave an `alarm` alone. Quiet hours run from `quiet_from` to `quiet_until` in
local time while `input_boolean.domosenso_notices_quiet_hours` is on; a window with `from` after
`until` spans midnight, and `from` equal to `until` is no window.

The order: `hub.attention` from `alarm` down, then severity from `critical` down, then `since` from
the oldest; the `id` breaks a tie.

A receipts, policy or index attribute of the wrong type counts as empty, so a broken memory sensor
does not empty the list. Like the receipts, the whole list goes to every open dashboard and Frame
with each change.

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
