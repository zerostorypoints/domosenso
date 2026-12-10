# SPEC-077: The notices hub, the home's one list of notices after policy and responses

- **Status:** draft, awaiting the maintainer's approval
- **Source:** the design `docs/superpowers/specs/2026-12-10-home-notices-design.md` (sections
  *Identity and lifecycle*, *Actions and responses*, *The home's policy*, *Where it lives in Home
  Assistant*, *Keeping it in step with the components*), and [SPEC-076](SPEC-076-2026-12-10-home-notices.md),
  the contract this spec builds on. Plan: `docs/superpowers/plans/2026-12-10-notices-hub.md`.

## Goal

A home with the `notices` component has one Home Assistant sensor with every active notice of the
home, after the home's policy and people's responses, and one way to respond. A surface reads that
sensor and the index of kinds and strings; it never reads a producer, applies the home's policy or
stores a response itself. This spec fixes the hub's entities, events, files and rules. No producer
and no surface is added here; with no component producing notices the hub shows an empty list.

Placement test (`docs/PRINCIPLES.md`):

1. Home Assistant stores nothing that says a notice was dismissed on one screen and is hidden on all
   of them, that three dismissals mean "stop asking", or that an `interrupt` is lowered after quiet
   hours begin.
2. Every home with more than one surface needs the same: **a component** (`notices`).
3. The home keeps its numbers: quiet hours, the daily cap, the strikes, the muted kinds.

## Devices and integrations

None. The hub reads template sensors of components and writes only its own helpers and sensors.

## Inputs

All optional; the defaults are the initial values of the helpers.

| name | type | default |
|---|---|---|
| `quiet_hours` | `{enabled, from, until}` | `{enabled: false, from: "22:00", until: "07:00"}` |
| `interrupts_per_day` | number | `6` |
| `receipts_kept` | number | `200` |
| `strikes` | number | `3` |

The home-wide policy lives in Home Assistant helpers, seeded once from these inputs and then tuned in
Home Assistant (the weather component's pattern: helpers without `initial`, a `*_seeded` flag, a
start automation, a reset script):

| id | meaning |
|---|---|
| `input_boolean.domosenso_notices_quiet_hours` | quiet hours on |
| `input_datetime.domosenso_notices_quiet_from`, `input_datetime.domosenso_notices_quiet_until` | the window; it may span midnight |
| `input_number.domosenso_notices_interrupts_per_day` | the daily cap on interrupts |

`script.domosenso_notices_reset_policy` seeds the helpers from the inputs again.

## What the hub provides

| id | what it is |
|---|---|
| `sensor.domosenso_notices` | the union of all producers after the rules below. State: the number of notices with `hub.hidden` false. Attributes: `component: notices`; `notices`, the list, each notice as its producer wrote it plus `hub`; `dropped`, a list of `{id, producer, reason}`, at most 20; `kinds_index`, the state of `sensor.domosenso_notice_kinds`, so a surface sees that the index is missing |
| `sensor.domosenso_notice_receipts` | the receipts the hub keeps. State: their number. Attributes: `component: notices`; `receipts`, newest last, cut to `receipts_kept` (default 200); `strikes`, `{kind id: count}` of `dismiss` and `not_useful` receipts; `presented`, `{date: "YYYY-MM-DD", count: n}`, the `presented` receipts of the home's local date |
| `sensor.domosenso_notice_policy` | per-kind overrides. State: the number of kinds with an override. Attributes: `component: notices`; `kinds`, `{kind id: {attention, quiet_exempt}}` |
| `sensor.domosenso_notice_kinds` | the index, below |
| `script.domosenso_notice_respond` | the one way to respond: fields `id`, `response`, and optionally `occurrence`, `revision`, `value`, `until`, `surface`; fills `revision` from the live notice with that `id` in `sensor.domosenso_notices` and `surface` with `script` when the caller gives none; fires `domosenso_notice_response` with these, `at` the current time, and `person` the `person.*` entity whose `user_id` is that of the caller, when there is one |
| `script.domosenso_notice_set_policy` | fields `kind`, and optionally `attention`, `quiet_exempt`; fires `domosenso_notice_policy`. The script puts into the event only the fields it was given; a caller resets a key by passing `null` explicitly |

The receipts and policy sensors are trigger-based and keep their content across restarts; their states
are numbers so that Home Assistant restores them. Every template entity carries the attribute
`component: notices`. The four sensors are excluded from the Recorder in the component's package.
The ids are fixed; there is no prefix input.

Home Assistant events:

| event | payload |
|---|---|
| `domosenso_notice_response` | a receipt as SPEC-076 defines it: `{id, occurrence?, revision, response, value?, until?, surface, person?, at}`. A surface may fire the event itself; the script is the convenience |
| `domosenso_notice_policy` | `{kind, attention, quiet_exempt}`, `attention` one of the attention values or `null`, `quiet_exempt` a boolean or `null`; `null` means back to the kind's own |

## The producer's carrier

A component that produces notices provides `sensor.<component id, with - as _>_notices`: state the
number of notices, attribute `notices` the list of notices as SPEC-076 defines them, attribute
`component` the component id. A producer is trigger-based, so `since` survives attribute changes and
restarts. The hub finds producers through the index, never through a list in its own code.

## The index

The render step leaves one file per component that declares `notices` in the home
(`domosenso/notices/<component id>.json`, managed): its kinds as declared and its `notice.*` strings
in every language it has. The CLI folds those files and the lock into the index.

`sensor.domosenso_notice_kinds` (`packages/domosenso_notice_kinds.yaml`): state the number of kinds.
Attributes:

- `component: domosenso`;
- `kinds`, a mapping `kind id -> {component, version, revision, class, subject, attention, severity,
  stability}`, with `version` that of the component in the lock, `attention` the kind's ceiling and
  `severity` the severities it can take;
- `producers`, a list of entity ids, sorted: `sensor.<id>_notices` for each component with at least one
  kind.

Files in the home's `www/domosenso/notices/`:

- `kinds.json`: `{"notice": 1, "kinds": {<kind id>: <the kind as declared, plus "component" and "version">}}`;
- `<lang>.json`, for every language any component has: `{"<component id>": {"notice.…": "…"}}`. A
  component without that language contributes its `en` strings. A key is resolved within the strings of
  the component named by the notice's `kind`.

Without a component that declares `notices`, none of these exists. When the index is missing or older
than the installed components (the hub installed before the first `render`, a component removed), the hub
shows nothing instead of everything unchecked, and `status` and `deploy` say
`notices index out of date: run domosenso render`. `verify` compares the running producers and the
running index with the home's: a notice whose kind the index does not have or whose class differs from
the indexed one, a producer that does not exist in Home Assistant, and an index in Home Assistant that
differs from the rendered one are each reported.

## The rules of the hub

`sensor.domosenso_notices` is a state-based template sensor, so it follows the producers it reads and
the clock. It applies these rules in this order. Timestamps are compared as moments, not as text.

1. **Producers.** The producers are those the index names. Without an index there are no notices and
   `dropped` is empty. A producer whose state is `unavailable` or `unknown`, or whose `notices` is not a
   list, contributes nothing and gets one `dropped` line with reason `producer_unavailable`; the other
   producers' notices are shown.
2. **What is dropped.** A notice is dropped and listed under `dropped` with the reason when:
   - it is not a mapping or has no string `id`: `malformed`, listed with `id: null`;
   - it has a string `id`, but its `since` or `updated` is not a timestamp with an offset (one without
     an offset does not parse), its `revision` is not an integer from 1, or its `occurrence` is neither
     a string, a number nor `null`: `malformed`, listed with its `id`. A number as `occurrence` is
     compared as its text, as receipts store it;
   - its `notice` is not `1`: `version`;
   - its `kind` is not in the index, or belongs to another component than the producer's: `unknown_kind`;
   - its `class`, `status`, `severity`, `attention` or `certainty` is not in its SPEC-076 enumeration,
     or its `class` differs from the kind's: `unknown_value`.

   A notice whose `status` is not `active`, whose `time.expires` is in the past, or whose
   `time.stale_after` passed longer ago than the distance from its `updated` to that `stale_after` is
   removed without a `dropped` line: these are ordinary endings. A `stale_after` before `updated` is a
   negative distance, so such a notice is removed at once. A `time.expires` or `time.stale_after` that is
   not a timestamp with an offset counts as absent.
3. **One `id`, one notice.** Of two notices with the same `id`, the one with the later `updated` wins; on
   a tie, the higher `revision`.
4. **Stale.** `hub.stale` is true once `time.stale_after` has passed; the notice stays until rule 2 removes it.
5. **Receipts.** The receipts that count for a notice are those with its `id` and, when the notice has an
   `occurrence`, the same `occurrence`; so yesterday's response to a repeating notice does not touch
   today's. Receipts are bound to the `id`, not to one copy of the notice.
   - `dismiss`: `hub.hidden` is true when the receipt's `at` is not before the notice's `since`. A
     producer that asserts the notice again does not bring it back. It returns when the notice resolves
     and starts again (a new `since`), or when it has `realert: true` and its `updated` is after the receipt.
   - `snooze`: hidden while now is before the receipt's `until`; `hub.hidden_until` is that moment. A
     `snooze` without `until` gets `at` plus 15 minutes when it is stored.
   - `acknowledge`: `hub.acknowledged` is true and `hub.attention` is at most `glance`, when the
     receipt's `at` is not before the notice's `since`; so one acknowledgement does not cover a later
     episode of a notice without `occurrence`.
   - `presented`, `useful`, `not_useful`, `wrong` and `answer` are kept for the source and the policy
     and do not hide a notice. `mute` is a response to a kind, below.
6. **Attention.** `hub.attention` is the lowest of:
   - the notice's `attention`;
   - the kind's ceiling in the index;
   - the kind's override in the policy sensor;
   - `silent`, when the kind has `strikes` (default 3) or more `dismiss` and `not_useful` receipts and the
     policy sensor has no override for the kind;
   - `glance`, during quiet hours, unless the kind is `quiet_exempt`;
   - `glance`, for an `interrupt`, when the `presented` count of the home's local date has reached
     `input_number.domosenso_notices_interrupts_per_day`.

   An `alarm` is not lowered by quiet hours or by the daily cap. Policy lowers and never raises.
7. **Order.** By `hub.attention` descending, then severity descending, then `since` ascending.

The hub ignores fields of a producer's notice it does not know and passes them through unchanged. A `hub` object set by a producer is replaced by the hub's.

The `hub` object, always with all five keys: `{attention, hidden, hidden_until, acknowledged, stale}`;
`attention` one of the four values, `hidden_until` a timestamp or `null`. It is set by the hub only;
`schemas/notice.schema.json` describes it as an optional property of a notice, and a consumer ignores
keys it does not know.

## Receipts and policy, the rules of storage

- A response event is stored when its payload is a mapping with a string `id`, a known `response`, an
  integer `revision`, a string `surface` (`schemas/receipt.schema.json` requires both), and, when
  `until` is present, an `until` that is not in the past. Anything else is ignored:
  nothing is stored and the sensors keep their content. A receipt without `at` gets the event's time.
- `kind` is not stored; it is the `id` up to the first `/`.
- Every `presented` receipt counts toward the interrupt count of the home's local date. A surface sends `presented` only
  when it actually interrupted someone, so the hub does not check the notice's attention. The count
  restarts on a new local date.
- The counts of `dismiss` and `not_useful` per kind are the strikes. A policy event for a kind sets that
  kind's strikes to 0.
- A `mute` response sets the notice's kind to `{attention: silent}` in the policy sensor, until a policy
  event turns it back up. A policy event changes only the keys it carries: a key absent from the payload keeps the kind's current value, `null` resets that key to the kind's own, and a kind left with both keys unset is removed.
- At most `receipts_kept` receipts are kept, the oldest cut first.

## Artifacts and layers

| Artifact | Layer | Rendered when |
|---|---|---|
| the `notices` component: package with the sensors, helpers and scripts above | managed | the home installs `notices` |
| `domosenso/notices/<component id>.json` | managed | the component declares `notices` |
| `packages/domosenso_notice_kinds.yaml`, `www/domosenso/notices/*.json` | managed | at least one such file exists |
| `domosenso/notices.inputs.yaml` | instance | the home sets inputs |

## Compatibility

Additive. A new component, a home adds it with `domosenso add notices`; nothing changes for a home that
does not. `render` writes the new files only for a home that has a component that declares `notices`; no
component does yet, so no render of an existing home changes. No existing entity changes. `sensor.<p>_attention`
stays as it is.

## Stability

Levels of `docs/COMPATIBILITY.md`.

| surface | level |
|---|---|
| Entity ids `sensor.domosenso_notices`, `sensor.domosenso_notice_receipts`, `sensor.domosenso_notice_policy`, `sensor.domosenso_notice_kinds`, `script.domosenso_notice_respond`, `script.domosenso_notice_set_policy`, and their attributes | ADDITIVE-ONLY |
| Events `domosenso_notice_response` and `domosenso_notice_policy` and their payloads | ADDITIVE-ONLY |
| The `hub` object of a notice and its five keys | ADDITIVE-ONLY |
| `www/domosenso/notices/kinds.json` and `www/domosenso/notices/<lang>.json` | ADDITIVE-ONLY |
| Helper ids `input_boolean.domosenso_notices_quiet_hours`, `input_datetime.domosenso_notices_quiet_from`, `input_datetime.domosenso_notices_quiet_until`, `input_number.domosenso_notices_interrupts_per_day` | STABLE |

## Tests

- Offline, the Jinja harness of `tests/test_weather_render.py`: each rule above as a table of producer
  states, an index, receipts, policy, helper states and a clock, asserting the notices in order with their
  `hub` and the `dropped` reasons; the storage rules with a faked `trigger`.
- `tests/test_notices.py`: a notice with a full `hub` object validates, one with `hub.attention: "loud"`
  does not, one without `hub` or with an extra key in it does.
- CLI tests of the index (deterministic, removal, stale, malformed file) and of `verify`.
- `tools/notices-hub-check.py` in a running Home Assistant: dismissal surviving a restart, snooze expiring,
  quiet hours with an `alarm`, strikes and their reset, `mute`.
- `catalog_check`, `tests/test_docs.py` and `tools/agents_check.py` for this spec and `docs/COMPATIBILITY.md`.

## Out of scope

- A history of resolved notices; the hub holds only what is active.
- Any card or page that draws notices; surfaces follow in their own specs. The hub's evidence is
  `tools/notices-hub-check.py`.
- Forwarding to phones (push) and to voice.
- The first producers and the attention sensor as a view of the hub.
- A producer's own acknowledgement (the finished timer, SPEC-031, SPEC-073): it stays authoritative, and
  the producer mirrors it.

## Open questions

None.
