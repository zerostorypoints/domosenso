# SPEC-076: Home notices, one format for what a home tells its people

Status: draft, awaiting the maintainer's approval. Source: the design
`docs/superpowers/specs/2026-12-10-home-notices-design.md`, which is the authority for everything this
spec leaves out (the notice's full field semantics, lifecycle, responses and policy, the hub, the
carrier in Home Assistant, today's sources as notices, the order of work). This spec fixes only the
**contract surface**: the version, the enumerations, the manifest file, the quantities, the
receipts, the translation namespace and the stability of each. Plan:
`docs/superpowers/plans/2026-12-10-home-notices-contract.md`.

## Goal

Any component says what it has to tell people in one shape, the **notice**; any surface (the Ramka
NG alert centre, the classic Ramka, Pocket, Frame, voice) draws a notice it has never seen from the
fields alone; a person's answer is recorded once for the home and reaches every surface and the
source. This spec adds the contract only. No behaviour changes: `sensor.<p>_attention`, the timer,
weather and school contracts stay as they are.

Placement test (`docs/PRINCIPLES.md`):

1. Home Assistant has `persistent_notification`, `notify` and Repairs; none carries how soon, how
   bad, how sure, progress, evidence or an answer that returns to the source, and none is meant for
   a wall screen.
2. A second home needs it: every home with a Ramka, Pocket or Frame shows the same kinds of things.
3. The home keeps only its inputs and its policy (quiet hours, caps, muted kinds).

## Approach

A notice contract with producers, one hub and receipts (design, approach C), chosen over growing the
attention item (A) and over Home Assistant's own notifications (B). This spec covers the contract
that the first piece of the design's order of work delivers; the hub and the first producers follow
in their own specs and pull requests.

## Devices and integrations

None. A contract, its schemas and its checks.

## Inputs

None. The home's policy (quiet hours, daily cap, muted kinds) belongs to the hub component and is
specified with it.

## The notice (`schemas/notice.schema.json`)

One document per notice, `notice: 1` as its version field. Fields, as in the design (*The notice*):

| field | meaning |
|---|---|
| `notice` | contract version, `1` |
| `id`, `occurrence` | identity: `<kind>/<subject type>:<subject key>`, or `<kind>` for the home; `occurrence` tells repeats of one notice apart and is required for `event` and `reminder` |
| `kind`, `class` | the kind declared in the component's `notices.yaml`; its class |
| `subject` | `{type, key}` |
| `status`, `revision`, `realert` | lifecycle, set by the source |
| `supersedes`, `group`, `relevance`, `audience` | replacement, folding, ordering of suggestions, where or for whom it matters |
| `since`, `updated`, `time` (`due`, `expires`, `stale_after`) | when |
| `severity`, `attention`, `certainty` | how bad, how much it may ask, how sure |
| `text` | translation keys plus `vars`; free text only with `facts` |
| `icon`, `facts`, `because`, `progress`, `actions` | presentation hint, evidence, reason codes, progress, what a person can do |

A fact takes one of two forms. With a `quantity` it is a measurement: `value` is a number.
Without one it is an observed state, for example an entity unavailable since a time: `entity` is
required and `value` is a string (up to 200 characters), a number or a boolean. A kind declares
each fact role, with a `quantity` only for a measurement; the catalog check verifies that quantity
against the quantities vocabulary. A notice's fact for a declared role must carry the kind's
quantity; a fact for a role the kind does not declare is not checked against the vocabulary.

Enumerations, verbatim:

| field | values |
|---|---|
| `class` | `condition`, `event`, `reminder`, `activity`, `suggestion`, `question` |
| `status` | `active`, `resolved`, `withdrawn`, `expired` |
| `severity` | `info`, `warning`, `critical` |
| `attention` | `silent`, `glance`, `interrupt`, `alarm`, ascending; a source sets the ceiling, the home's policy may lower it and never raises it |
| `certainty` | `observed`, `inferred`, `hypothesis`; a `hypothesis` is never above `glance` |
| `subject.type` | `room`, `device`, `plant`, `person`, `home` |
| action `type` | `open`, `act`, `answer` |
| action `style` | `default`, `positive`, `destructive` |
| action `confirmation` | `none`, `confirm`; only on an `act` action; `none` when absent |
| `action_state.status` | `pending`, `completed`, `failed` |
| response | `presented`, `acknowledge`, `snooze`, `dismiss`, `useful`, `not_useful`, `wrong`, `mute`, `answer`, `restore` (added by SPEC-080) |

Rules the catalog validator enforces on a notice or an example of one: `expires` is required for
`event`, `reminder`, `suggestion` and `question`; `occurrence` is required for `event` and
`reminder`, so yesterday's acknowledgement of a repeating timer or school morning does not silence
today's; `facts` are required for `suggestion` and `question`; every enumerated field takes only
its values.

Actions: an `open` action requires `page` and may name a `sheet`; an `act` action names exactly one
of `action` and `run`, and may carry `confirmation` and `style`; only an `act` action carries `confirmation`. It is `none` (the
default when absent) or `confirm`: the surface asks before sending. A notice's action repeats its
kind's declaration for the same `id`: `type`, `action`, `run`, `page`, `sheet` and `confirmation`
are equal to it.

A notice read from the hub carries one more optional object, `hub`, set by the hub and never by a
producer; [SPEC-077](SPEC-077-2026-12-10-notices-hub.md) defines it.

Rules of behaviour that producers, the hub and surfaces follow (the design carries the reasons;
no schema checks them): a status is ended only by the source, never by a response; an update is
silent unless `realert` is true.

Consumer rule: a consumer ignores fields it does not know. A consumer drops and logs a notice or a
receipt that carries an enumeration value it does not know (class, status, severity, attention, certainty, subject type, action type, action style, confirmation, action state status, response), as it does a notice of an
unknown kind. A breaking change is `notice: 2`, with the old shape served beside it for one version.

## The manifest file (`notices.yaml`, `schemas/notices.schema.json`)

A component declares the notices it can emit: `notices: {version: 1, definition: notices.yaml}` in
`component.yaml`, beside `assistant` and `assistant_actions`. Per kind: `id`, `class`, `subject`,
the severities it can take, its attention ceiling, the fact roles with their quantities, reason
codes, actions, default `expires` and `stale_after`, the translation keys, and an optional legacy
mapping to an attention item. Each kind carries:

- `stability`: `stable`, `additive-only` or `experimental`;
- `revision`: an integer, raised by a change the release preflight treats as breaking (design,
  *Keeping it in step with the components*, rule 3). Lowering a kind's `stability` from `stable` or
  `additive-only` to `experimental` is breaking, and so is, on an action kept, a changed `type`,
  `action`, `run`, `page` or `sheet`, a `confirmation` weakened from `confirm` to `none` or absent,
  a removed answer option or a changed `label_key`. Raising `additive-only` to `stable` or
  `confirmation` from `none` to `confirm` is not.

A kind is declared once, in its component's `notices.yaml`; its translations, examples and index
line are checked against it or generated from it. References are checked as the design's rule 2
states: a fact's quantity must be measured by an entity the same manifest lists under `provides`,
`consumes` or `upstream` with that quantity; a `run` script must be in the component's own
`provides`; an `action` of another component must exist there and be listed under `consumes`.

## What an entity means (typed `provides` and `consumes`)

Entries of `provides.entities` and `consumes` gain optional `quantity` (a quantity id) and
`subject` (a subject type), e.g. `{id: "sensor.<air>_carbon_dioxide", quantity: co2, subject: room}`.
`provides` and `consumes` get a schema in `schemas/component.schema.json`; today they are an untyped
object and an untyped array. The reference checks above read these fields.

## Quantities (`quantities/<id>.yaml`)

The measurable things components talk about, so two components mean the same by `pm2_5`. Fields:
`id`, `units`, Home Assistant `device_class`, names. First set of ids: `temperature`, `humidity`,
`co2`, `pm2_5`, `voc`, `nox`, `noise`, `illuminance`, `power`, `soil_moisture`, `wind`. The ids
match `schemas/frame-assistant-metadata.schema.json`; `voc` and `nox` are the sensors' indices, not
concentrations, and the quantity says so.

## Receipts

A response is a receipt: `{id, occurrence?, revision, response, value?, until?, surface, person?,
at}`, stored once for the home and bound to the `id` and `occurrence`, not to one copy. The
standard responses need no declaration; the class decides which apply. A person's response never
changes `status`. A receipt has no version field of its own: it follows the version of the
notice contract (`notice: 1`). Where a source has its own acknowledgement (the finished timer, SPEC-031,
SPEC-073), that one stays authoritative and the notice mirrors it.

## Translations

Keys of notices live under the namespace `notice.*` in the component's `translations/`. A key is
resolved within the translations of the component named by the notice's `kind` (the part before
the dot), so two components may use the same key. The render step bundles the `notice.*` strings
of every installed component per language, keyed by component id:
`{"<component id>": {"notice.…": "…"}}`; a notice carries keys, not text.

## Stability

| surface | level |
|---|---|
| `notice.schema.json`: fields, their meaning, `notice: 1` | ADDITIVE-ONLY |
| The enumerations above: class, status, severity, attention, certainty, subject type, action type, action style, confirmation, action state status, response | STABLE |
| `quantities/<id>.yaml` ids | STABLE |
| `notices.yaml` shape (`notices.schema.json`) | ADDITIVE-ONLY |
| A kind of a component | its own `stability` (`stable`, `additive-only`, `experimental`), changed only with a higher `revision` |
| `notice.*` translation keys | STABLE as keys; new keys ADDITIVE-ONLY |

`sensor.<p>_attention` stays STABLE; its replacement follows the deprecation protocol of
`docs/COMPATIBILITY.md`.

## Artifacts and ownership

| Artifact | Layer | Rendered when |
|---|---|---|
| `schemas/notice.schema.json`, `schemas/notices.schema.json` | catalog | always |
| `quantities/<id>.yaml` | catalog | always |
| `schemas/receipt.schema.json` | catalog | always |
| `schemas/component.schema.json`: gains `notices`, typed `provides.entities` and `consumes` | catalog | always |
| `notices.yaml` of a component | managed | the manifest declares `notices` |

`docs/superpowers/plans/2026-12-10-home-notices-contract.md` creates the schemas, the quantities,
the validator and the checks.

## Compatibility

- No component declares `notices` yet, so every render is byte-identical to today's.
- No input removed or renamed; no entity added, changed or removed.
- climate-air 0.3.2: its `provides.entities` gain `quantity` and `subject`. `provides` is part of
  the contract `tools/release.py` compares, so the annotation raises the version, with an entry in
  `components/climate-air/UPGRADE.md`; a home runs `update` and nothing else.
- The release preflight refuses a breaking change to a kind without a higher `revision`, a version
  bump and an UPGRADE.md entry naming the kind; no component declares a kind yet.

## Tests

- `catalog_check` validates `quantities/`, every `notices.yaml` and every example notice against the
  schemas, and the references of a kind against the manifest.
- Fixtures use fictional rooms (`living_room`, `workshop`); `tests/test_catalog_content.py::test_privacy`
  covers the new directories (`quantities/` among its scanned roots).
- `tests/test_docs.py` and `tools/agents_check.py` for this spec and `docs/COMPATIBILITY.md`.

## Out of scope

The hub component, its policy and the receipt store; the carrier entities in Home Assistant; the
first producers and the attention sensor as a view; the `activity`, `effects` and lever metadata of
kinds and the `domosenso graph` tool; the Frame
bridge as producer and consumer; the assistant and its knowledge base; phone push; layout. Each
gets its own spec or amendment.

## Open questions

- CO2 limit and plant moisture limit exist twice (the Ramka's inputs and climate-air's helpers).
  Which becomes the one limit is decided when climate-air becomes a producer; it does not block the
  contract. Design, *Open question for the maintainer*. *Answered 2026-12-11 in
  [SPEC-078](SPEC-078-2026-12-11-notices-first-producers.md): both limits stay and the notice follows
  the producing component's own limit.*
