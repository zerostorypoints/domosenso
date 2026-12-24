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
| `hidden_at` | time of the effective hide, dismissal or snooze, when present |
| `legacy_hidden` | true for a dismissal or snooze that older clients can restore |
| `hidden` | hidden, dismissed, or snoozed and the snooze has not ended |
| `hidden_until` | the end of the snooze; `null` when the notice is not snoozed or is dismissed |
| `acknowledged` | someone acknowledged it |
| `stale` | its `time.stale_after` has passed |

A hidden notice stays in the list with `hidden: true`; a surface decides whether to show it.

`dropped` lists at most 20 lines `{id, producer, reason}`, in the order of the producers and their
notices:

| reason | when |
|---|---|
| `producer_unavailable` | the producer is `unavailable` or `unknown`, or its `notices` is not a list (`id: null`) |
| `malformed` | not a mapping or no string `id` (`id: null`); or an `id` that is not a notice id as below, `since` or `updated` not a timestamp with an offset, `revision` not a whole number from 1, or `occurrence` neither text, a number nor `null` (with the notice's `id`) |
| `version` | `notice` is not `1` |
| `unknown_kind` | the `kind` is not in the index, or the index names another component for it than the producer's (the producer's entity id is `sensor.<component, - as _>_notices`) |
| `unknown_value` | `class`, `status`, `severity`, `attention`, `certainty` or `subject.type` outside its enumeration (a `subject` that is not a mapping has no type), or `class` not the kind's |

**A notice id** is the one the receipt schema accepts (`schemas/receipt.schema.json`, `notice_id`), at most
200 characters: the kind's id, then optionally `/` and the subject as `<type>:<key>`, with `<type>` one
of `room`, `device`, `plant`, `person` (a notice about the home has no subject part) and `<key>` of
lowercase letters, digits, `_` and `.`. So `climate-air.co2_high/room:living_room` and
`weather.warning` are ids; `plants.dry/plant:Fern`, `plants.dry/plant:fern-2` and an id of 201
characters are not. The hub drops a notice with any other id as `malformed`, because the receipts
sensor would refuse every answer to it: a surface would offer buttons whose answers never arrive.
The template holds the rule once (`NOTICE_ID`, `NOTICE_ID_MAX`, `id_ok`) for both checks.

The hub checks those six enumerations; action type, action style, confirmation and action state
status are left to the surface that draws actions. Dropped notices are listed here and not written to
the Home Assistant log.

Of the copies with one `id` the later `updated` wins, on a tie the higher `revision`, and only then
are endings applied: a copy that is `resolved`, `withdrawn` or `expired`, whose `time.expires` has
passed, or whose `time.stale_after` passed longer ago than the distance from `updated` to it, is
removed without a line, so a newer ended copy removes the notice though an older `active` copy is
still asserted. A `stale_after` before `updated` removes it at once. A `time.expires` or
`time.stale_after` that is not a timestamp with an offset counts as absent, and so does a `time` that
is not a mapping. All times are compared as moments. `supersedes` is passed through; a surface drops
the notices a shown notice supersedes.

Receipts count for a notice when they have its `id` and, when the notice has an `occurrence`, the
same `occurrence`; an `occurrence` that is a number is compared as its text, as receipts store it.
A `dismiss` hides it when its `at` is not before the notice's `since`, until the
notice starts again (a new `since`) or, with `realert: true`, is updated after the receipt. A
`snooze` hides it until its `until`. An `acknowledge` whose `at` is not before the notice's `since`
sets `acknowledged`, and each counted `acknowledge` lowers `attention` one level from the level the hub would
otherwise show before quiet hours and the cap (the lower of the notice, the kind's ceiling and the policy's
override), never below `glance`: an `alarm` is an `interrupt` after one and a `glance` after two. A `restore`
undoes the notice's earlier `dismiss` and `snooze` receipts (a later `dismiss` or `snooze` hides it again) and
leaves the strikes alone. `sensor.domosenso_notices` also carries `responses`, the response values the hub
stores, `restore` among them; an older hub lacks it.

`hub.attention` is the lowest of the notice's `attention`, the kind's ceiling in the index, the
kind's `attention` in the policy sensor, `silent` when the kind's strikes have reached the `strikes`
input and the policy sets no `attention` for the kind, `glance` for a `hypothesis`, `glance` in quiet
hours unless the policy marks the kind `quiet_exempt`, and `glance` for an `interrupt` once today's
`presented` count has reached `input_number.domosenso_notices_interrupts_per_day`. With no
`presented` receipt today the count is 0, so a cap of 0 lowers every `interrupt`; a helper without a
number sets no cap. Quiet hours and the cap leave an `alarm` alone until it is acknowledged. A `critical` notice is not lowered
by strikes or by a `mute`; only an `attention` set through `script.domosenso_notice_set_policy` (or a
policy event) lowers it. Quiet hours run from `quiet_from` to `quiet_until` in
local time while `input_boolean.domosenso_notices_quiet_hours` is on; a window with `from` after
`until` spans midnight, and `from` equal to `until` is no window.

The order: `hub.attention` from `alarm` down, then severity from `critical` down, then `since` from
the oldest; the `id` breaks a tie.

A receipts, policy or index attribute of the wrong type counts as empty, so a broken memory sensor
does not empty the list. Like the receipts, the whole list goes to every open dashboard and Frame
with each change.

## Routine reminders and send history

A client checks for `hide` in the hub's `responses` and sends the displayed
`since` as `expected_since` with the id, revision and occurrence (when present).
Only routine conditions at glance or silent can be hidden this way. A hide adds
no strikes. Use the same guard with `snooze` (15 minutes by default). Restore
also passes the displayed `hub.hidden_at` as `expected_hidden_at`. The same timestamp is required on direct guarded restore events.
A delayed restore cannot clear a later response.
The Hub ignores a stale response. Older clients can restore legacy dismissals
and snoozes. Restoring a guarded response requires a matching guard. A new episode, escalation or explicit realert
ends a guarded hide. Every screen of this HA sees the result. Source readings
and scheduled actions continue.

Plants emits `domosenso_notice_send` for watering, a missing reading and new
sensors. Home Assistant Recorder keeps the stages of `sensor.domosenso_notice_send`
according to the home's retention policy. Its `coverage_start` marks activation,
not guaranteed continuity. Its `record` contains only the attempt id, UTC event
time, topic, channel, count and stage. `returned` means the action returned to
HA. Delivery is unknown. A single `attempt` has no recorded outcome. Earlier
sends and unrelated notifications are outside this history.

The CLI needs all installed notice sources to build an index. If a partial
checkout is missing any, render the full home before a component-only update.

## Responding

A surface either calls `script.domosenso_notice_respond` or fires `domosenso_notice_response` itself
with a receipt (`id`, `revision`, `response`, `surface`, and `at`; `occurrence`, `value`, `until`,
`person` when they apply). The receipts sensor stores a payload only when it has the receipt schema's
types and lengths: `id` a notice id of at most 200 characters, `response` one of the schema's values,
`revision` an integer from 1 (not `true`), `surface` text of 1 to 100 characters, `occurrence` (at
most 100), `value` (at most 200) and `person` (1 to 100) text or absent, never `true` or `false`, and
an `until`, when there is one, a timestamp with an offset that is not in the past. Anything else is
dropped whole and without a trace, not even in the Home Assistant log: check the event in Developer
tools → Events when a response does not show.

An `at` later than the moment the event was fired is stored as that moment, so a screen whose clock
runs ahead cannot hide later episodes; an `until` more than 24 hours after `at` is stored as `at`
plus 24 hours. The hub applies a response whatever the notice's class: offering only the responses
that apply to a class is the surface's job. `wrong` is only stored; the producer reads it and
withdraws the notice.

A `surface`, `occurrence` or `value` that arrives as a number is stored as text: Home Assistant
turns a number given as text to the script into a number. An empty `occurrence`, `value` or `until`
is absent, and a stored receipt carries only the fields it has.

The script fills `revision` from the live notice in `sensor.domosenso_notices`, `surface` with
`script`, `at` with the current time and `person` with the `person.*` entity of the Home Assistant
user who called it. Without the live notice and without a given `revision` it fires nothing. The
optional fields a caller leaves out go out as `null`, which the hub treats as absent.

`script.domosenso_notice_set_policy` sets a kind's `attention` (the most it may ask for) and
`quiet_exempt`; only the fields given go into the event, and `null` returns a key to the kind's own.
The `kind` must be a kind id (`component.name`, at most 200 characters). A `mute` response silences
the notice's kind and marks the override `source: mute`, which a `critical` notice of the kind does
not obey; setting `attention` through the script replaces the mark. A policy event clears the kind's
strikes. The policy sensor keeps at most 200 kinds: a new kind beyond them is ignored.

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
a backup restored from before a response does not have it. Home Assistant writes that restore data
periodically and at a clean stop, so a power cut can lose the last responses and a dismissed notice
can return; this is Home Assistant's behaviour, not a guarantee of this component.

Strikes do not expire: they stay until a policy event for the kind clears them.

`sensor.domosenso_notice_kinds` is kept out of the Recorder by its own package
(`packages/domosenso_notice_kinds.yaml`, written by the CLI), so a home with a producer and no hub
does not record it either.

## Reviewed conditions

For a routine condition, call `script.domosenso_notice_respond` with `response: seen`,
the displayed id, revision, expected_since and occurrence when present. The optional
`hub.seen_at` suppresses the header marker while the condition remains in the centre.
Hide, snooze, restore, escalation and a newer producer reminder (`time.reminded_at`)
can end that suppression. Expiry is still governed by `time.expires`. An inspection
neither acknowledges an alarm nor adds a strike.
