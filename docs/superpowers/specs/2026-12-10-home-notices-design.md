# Home notices: one format for what a home tells its people

Design, 2026-12-10. Status: draft for the maintainer's review. Not a numbered spec yet; the
contract part becomes one (`SPEC-076`, if still free) after approval.

## Intent

The maintainer wants a home assistant that speaks up on its own: it knows what is in the home and
who is there, notices that a device changes the air or the temperature, and offers something
useful. Looking at what exists, every part of the catalog that already tells people something does
it in its own shape:

| Today | Shape | Lives in |
|---|---|---|
| Ramka NG attention (air, weather warning, charger, plant, open contact, dishwasher) | `{key, icon, label_key, vars, page, sheet, since}` in `sensor.<p>_attention` | ramka (SPEC-072) |
| Wind and weather banner | `sensor.weather_wind_level`, `binary_sensor.weather_warning`, banner helpers | weather, ramka (SPEC-056) |
| Timer pill and full-screen alarm | timer entities, a per-run acknowledgement through the bridge, 5 min sound bound | timers, ramka's cards, Frame (SPEC-031, SPEC-073) |
| Battery, charger and screen-client alerts | an `alert_notify` action | ramka |
| School departure reminder | bridge job and result, native screen | domosenso-frame-ha, domosenso-frame |
| Home Status ventilation suggestion | `show / wait / skip` with reasons, defer, outcome memory | domosenso-frame-ha, domosenso-frame |
| Dishwasher duty claim, printer run | status inputs and card logic | ramka |

A screen that wants to show "everything that needs a person now" has to know each of these. An
assistant that wants to add a suggestion has nowhere to put it. So the first step toward the
assistant is a shared format: any component says what it has to tell, any surface (the Ramka NG
alert centre, the classic Ramka, Pocket, Frame, voice) shows it in its own way, and a person's
answer reaches every surface.

The second step is in the metadata. The catalog says how to recognise hardware (`kinds/`) and what
a component measures (`assistant.yaml`). It does not say what a device does to its surroundings or
what counteracts that, so nothing can connect "the printer is running" to "PM2.5 in that room
rises". The maintainer's direction: that knowledge, at least the starting set, comes from
Domosenso's metadata, not from a model's general knowledge.

Placement test (`docs/PRINCIPLES.md`): (1) Home Assistant has `persistent_notification` (id, title,
message), `notify` and Repairs; none carries how soon, how bad, how sure, progress, evidence or an
answer that returns to the source, and none is meant for a wall screen. (2) A second home needs it:
every home with a Ramka, Pocket or Frame shows the same kinds of things. (3) The home keeps only its
inputs and its policy (quiet hours, caps, muted kinds). A contract plus a small component.

## Goals

- One item format, the **notice**, for conditions, events, reminders, running activities,
  suggestions and questions.
- A component declares the notices it can emit in its manifest; a surface draws a notice it has
  never seen before from the fields alone.
- A person's response (acknowledge, snooze, dismiss, feedback, answer) is recorded once for the
  home and seen by every surface and by the source.
- Metadata that lets a tool build the home's dependency graph: what is where, what it measures,
  what it affects, what counteracts it.
- Works on core Home Assistant with browser cards; the Frame bridge is one more producer and
  consumer, not a requirement. Only what already needs the bridge keeps needing it (assistant
  actions with grants, the finished-timer alarm).

## Non-goals

- The assistant's reasoning, its knowledge base and any model training. They consume this; each
  gets its own design.
- Phone push. A notice can be forwarded to `notify`, but delivery to phones is not designed here.
- Replacing the timer, weather or school contracts. They keep their entities; they gain a notice.
- Layout. The format carries no colours, sizes or positions.

## Anti-goals

- A notice nobody can explain. Every suggestion carries the readings it came from.
- More interruptions than today. The format must make it easier to be quiet, not louder.
- A second place to configure what Home Assistant configures, or a home database beside it.
- Anything that actuates on its own. An action on a notice runs only when a person confirms it.

## Constraints

- Home Assistant Container, no add-ons; components render YAML packages and cards.
- `sensor.<p>_attention` is `stable`: a replacement follows the deprecation protocol of
  `docs/COMPATIBILITY.md` (a bridge for one version, an `UPGRADE.md` entry, then removal).
- Text is translation keys plus values, in the component's `translations/`, as everywhere else.
  The keys need a new namespace, `notice.*`; `docs/COMPATIBILITY.md` lists `meta.*`, `ui.*` and
  `card.*` and is amended with it.
- Entities with large attributes are excluded from the Recorder in the component's own package,
  as the ramka does for its own.
- No household data in the catalog; fixtures use fictional rooms and names.

## Approaches

**A. Grow the attention item.** Add fields to `{key, icon, label_key, vars, page, sheet, since}`.
Cheapest, and Ramka NG reads it already. But the sensor belongs to the ramka component, so Pocket
and Frame would depend on a display to learn that a plant is dry, which the shared-home-metadata
design rules out; and a template sensor has no place for a response or a lifecycle.

**B. Use Home Assistant's own.** `persistent_notification` for items, Repairs for problems, mobile
actionable notifications for answers. No new contract. But the three do not share an identity or a
severity, none has progress, evidence or expiry of its content, and answers return as events with
no record. Good as sinks, not as the model.

**C. A notice contract with producers, one hub and receipts (chosen).** Each component publishes
its notices in one declared shape; a small `notices` component joins them, applies the home's
policy and records responses; surfaces read the hub. More work than A, but it is the only one where
a new producer (the assistant) and a new surface need no change in each other. A and B remain: the
attention sensor becomes a view of the hub, and the hub can forward to `notify`.
*Amended 2026-12-11 ([SPEC-078](../../../.ai/specs/SPEC-078-2026-12-11-notices-first-producers.md)):
the attention sensor does not become a view; it stays as it is for homes without the hub.*

## The notice

```yaml
notice: 1                                  # contract version
id: climate-air.co2_high/room:living_room  # stable; the same id is the same thing, updated in place
occurrence: null                           # required for event and reminder: which time this is (a run id, a date)
kind: climate-air.co2_high                 # declared in the component's notices.yaml
class: condition                           # condition | event | reminder | activity | suggestion | question
subject: {type: room, key: living_room}    # room | device | plant | person | home
status: active                             # active | resolved | withdrawn | expired   (set by the source)
revision: 3                                # rises when something a person would care about changed
realert: false                             # true: this revision may announce itself again
supersedes: []                             # ids this notice replaces; surfaces drop them
since: 2026-12-10T18:40:00+01:00
updated: 2026-12-10T19:05:00+01:00
time:
  due: null                                # reminder: the moment to act; activity: the expected end
  expires: null                            # after this the notice is gone whatever the source does
  stale_after: 2026-12-10T19:20:00+01:00   # no update by then: surfaces mark it stale, then drop it
severity: warning                          # info | warning | critical: how bad it is
attention: glance                          # silent | glance | interrupt | alarm: the most it may ask for
certainty: observed                        # observed | inferred | hypothesis
text:
  title_key: notice.co2_high.title
  body_key: notice.co2_high.body
  short_key: notice.co2_high.short         # optional, a few characters for a pill or a strip
  speech_key: notice.co2_high.speech       # optional, a shorter spoken form
  vars: {room: Living room, value: 1420}
icon: air
facts:                                     # the evidence; required for suggestion and question
  - {role: co2, quantity: co2, value: 1420, unit: ppm, entity: sensor.living_room_carbon_dioxide,
     at: 2026-12-10T19:05:00+01:00, baseline: 650}
  # an observed state has no quantity, and its value may be text:
  # - {role: state, entity: sensor.workshop_co2, value: unavailable, at: 2026-12-10T18:00:00+01:00}
because: [above_limit, rising]             # reason codes of the kind, translated by the component
progress: null                             # activity: {value: 40, max: 100, unit: "%"}
actions:
  - {id: open, type: open, page: air}
group: climate-air.co2_high                # surfaces may fold several of a group into one line
relevance: null                            # suggestion: 0..1, orders suggestions among themselves
audience: {room: living_room}              # optional: where or for whom it matters; default the home
```

A fact is a measurement or an observed state. A measurement has a `quantity` and a numeric
`value`. A state has no quantity: it names the `entity` and its `value` is a string, a number or a
boolean ("unavailable since 18:00", "3 failures"). A kind declares the roles it uses, with a
`quantity` only for measurements; the catalog check verifies that quantity against the vocabulary.
A notice's fact for a declared role carries the kind's quantity; a fact for a role the kind does
not declare is not checked against the vocabulary.

### Three things kept apart

Most of the confusion in the current shapes comes from one field doing three jobs.

- **Severity** is a fact about the home: a low rinse aid is `info`, CO2 over the limit is
  `warning`, a smoke alarm is `critical`.
- **Attention** is how much the notice may ask of a person, and the source only sets the ceiling.
  A finished timer is `info` and `alarm`; an official storm warning is `warning` and `glance`.
  The home's policy can lower it (quiet hours, a muted kind, nobody near the screen) and never
  raises it.
- **Certainty** says where it came from: a reading (`observed`), a conclusion from readings
  (`inferred`), or something the catalog expects and this home has not confirmed (`hypothesis`).
  A surface may phrase the three differently; a `hypothesis` is never above `glance`.

| attention | a surface may |
|---|---|
| `silent` | list it in the centre and in a daily summary |
| `glance` | show it where a person looks anyway: a pill, a status line, a dot on the rail |
| `interrupt` | put a card or toast over the current page while someone is there |
| `alarm` | take the whole screen with sound until answered; sound bounded as in SPEC-073 (5 min) |

### Classes

| class | what it is | ends when | today's examples |
|---|---|---|---|
| `condition` | something is outside what the home wants and stays so | the source resolves it | CO2 over the limit, a dry plant, a window open too long, the charger, a weather warning |
| `event` | something happened once | acknowledged or `expires` | the dishwasher finished, a print finished, a backup failed |
| `reminder` | something is due at a time | `due` passed and acknowledged, or `expires` | school departure, a calendar event, a timer's end |
| `activity` | something is running | the source resolves it | a running timer, the dishwasher, a print with its progress |
| `suggestion` | a proposal with its evidence | answered, or `expires` | Home Status "air the room now" |
| `question` | the home asks a person | answered, or `expires` | "is the device in the workshop a 3D printer?" |

`expires` is required for `event`, `reminder`, `suggestion` and `question`. A daily summary is not
a class: it is a surface collecting the day's `silent` and resolved notices.

### Identity and lifecycle

- `id` is `<kind>/<subject type>:<subject key>` or `<kind>` when the subject is the home. One
  thing has one notice; an update replaces it in place. A consumer keeps the copy with the later
  `updated` and discards an older one that arrives late.
- An update is silent by default: a value changing (1420 to 1480 ppm) rewrites the text and
  nothing else. A surface announces a notice again only when the update carries `realert: true`,
  which a producer may set when severity or attention rose. Re-alert is its own flag in the Web
  Notifications API (`renotify`) and in Android (`setOnlyAlertOnce`) for the same reason.
- The source ends a notice with `resolved` (the cause went away), `withdrawn` (it was wrong) or by
  letting it expire. A person's response never changes `status`; it is a receipt (below). The two
  are different: a dismissed CO2 notice is still true.
- A producer that stops updating is caught by `stale_after`: surfaces first mark the notice as
  outdated, then drop it, so a crashed source leaves no permanent alarm on the wall. Stale,
  expired and ended are three states, as in Apple's Live Activities.
- Something that happens again and again under one `id` (a timer finishing, the dishwasher
  finishing, a school morning) carries an `occurrence`: the run id or the date. A notice of class
  `event` or `reminder` always carries one. A receipt applies to one occurrence, so yesterday's
  acknowledgement does not silence today's.
- A receipt is bound to the `id` (and `occurrence`), not to one copy of the notice. A producer that re-asserts a
  dismissed notice does not bring it back; Home Assistant's Repairs treats an ignored issue the
  same way. It returns when it resolves and starts again, or when it re-alerts.

### Text

Keys and values, as the attention item does today. A surface cannot resolve another component's
keys by itself: Home Assistant does not translate attributes, and each card bundles only its own
component's strings. So the render step writes one file per language with the `notice.*` strings
of every installed component (`www/domosenso/notices/<lang>.json`), keyed by component id:
`{"<component id>": {"notice.…": "…"}}`. A key is resolved within the strings of the component
named by the notice's `kind` (the part before the dot), so two components may use the same key.
Every surface loads the file of its own language, and the bridge hands the same file to native
Frame. A notice carries keys only; two screens in two languages show the same notice correctly. My call: the alternative, the
hub publishing resolved text, breaks as soon as screens differ in language.

A producer that composes sentences (the
assistant) may send `text: {title, body, lang}` instead of keys; it must then send `facts`, and a
surface in another language falls back to the kind's generic key. Reason codes in `because` are
declared per kind and translated, like the Home Status reasons.

### Actions and responses

A notice lists what a person can do beyond the standard responses:

| type | fields | meaning |
|---|---|---|
| `open` | `page` (required), `sheet` | where the detail is; a surface without that page ignores it |
| `act` | `action` or `run`, `confirmation`, `style` | something a person can do about it, in one of two forms. `action`: an action declared in a component's `assistant-actions.yaml` (`awnings.retract`); grants and execution exist only in the Frame bridge, so a surface without the bridge does not offer it. `run`: a script the producing component provides and names in its `notices.yaml` (the timer's +1 min, the dishwasher's duty claim); Home Assistant runs it with the permissions of the person who tapped, as for any dashboard button. `confirmation` is `none` (the default when absent) or `confirm`: the surface asks before sending. `style` is `default`, `positive` or `destructive`. While it runs the notice carries `action_state: {id, status: pending / completed / failed}`, so every surface shows the same outcome |
| `answer` | `options: [{value, label_key}]` | the choices of a `question` |

A notice's action repeats what its kind declares for the same `id`: `type`, `action`, `run`,
`page`, `sheet` and `confirmation` are equal to the declaration (an absent `confirmation` is
`none` on both sides).

Standard responses need no declaration; the class decides which apply:

| response | applies to | effect |
|---|---|---|
| `presented` | any, at `interrupt` or `alarm` | sent by a surface when it actually interrupted someone; this is what the daily cap counts |
| `acknowledge` | event, reminder, activity end, interrupt, alarm | recorded; stops sound on every surface |
| `snooze` | condition, reminder, suggestion | hidden until `until`; default 15 min, as Home Status defers today |
| `dismiss` | condition, suggestion | hidden until it resolves and starts again, or re-alerts |
| `useful` / `not_useful` / `wrong` | suggestion | recorded for the source; `wrong` also asks the source to withdraw |
| `restore` | condition, reminder, suggestion | undoes a dismiss or snooze; the strikes stay (added by SPEC-083) |
| `mute` | any kind the home may mute | the kind drops to `silent` in the home's policy until turned back up |
| `answer` | question | recorded with `value` |

A response is a **receipt**: `{id, occurrence?, revision, response, value?, until?, surface, person?, at}`. It
has no version field of its own and follows the notice contract's version. It is stored once for the home. Dismissing on the iPad clears the wall tablet, as the timer alarm
already does. The source reads its own receipts; that is how an answer or a "wrong" comes back.
A dismissal never stops the thing the notice is about: dismissing a running print's notice does
not cancel the print.

Where a source already has its own acknowledgement, that one stays authoritative and the notice
mirrors it. The finished timer is acknowledged per run through the bridge (SPEC-031, SPEC-073);
the `timers` producer forwards a hub `acknowledge` to that call and resolves the notice when the
timer's own receipt exists. Nothing about the alarm changes.

### The home's policy

Split in two. The hub applies what is true for the whole home and publishes, per notice, the
attention it allows now. A surface applies what only it knows, whether someone is near it, and
tells the hub with `presented` when it did interrupt.

The home-wide part is owned by the home, as Home Assistant helpers of the hub: quiet hours (everything capped at
`glance` except kinds the home lists), a cap on `interrupt` notices per day, kinds muted, and a
rule that three `dismiss` or `not_useful` on one kind lower that kind to `silent` until someone
turns it back up. Defaults ship with the component; the numbers are the home's.

## Where it lives in Home Assistant

My call on the carrier; the builder may change it if the contract above holds.

- A producing component provides `sensor.<component>_notices`: state the count, attribute
  `notices` the list. Trigger-based template entities, as the attention sensor is today, so `since`
  survives attribute changes and restarts.
- A new component **`notices`** (the hub) provides `sensor.domosenso_notices` (the union after
  policy), `sensor.domosenso_notice_receipts`, the policy helpers and one way to respond: the event
  `domosenso_notice_response` and a script that fires it. It finds producers by a label or by the
  manifest's `provides`, not by a hard-coded list.
- The Frame bridge publishes the assistant's suggestions and the school reminder as a producer and
  hands the hub's list to native Frame, which needs no second format.
- `sensor.<p>_attention` stays and keeps its values. In the ramka minor that adopts the hub it is
  computed from the hub's notices, but only from kinds that declare a legacy mapping in
  `notices.yaml` (`attention_legacy: {key: "air_<room>", label_key: ng.attention.air, icon: ...}`), so
  today's keys, label keys and icons come out unchanged, including `dishwasher`; `vars`, `page`,
  `sheet` and `since` are copied. Delays that exist today (the charger's 30 minutes) stay in the
  producer. The sensor is then deprecated and removed by the protocol of `docs/COMPATIBILITY.md`.
  *Amended 2026-12-11 ([SPEC-078](../../../.ai/specs/SPEC-078-2026-12-11-notices-first-producers.md)):
  not built. The attention sensor stays as it is for homes without the hub and is deprecated later;
  every kind has `attention_legacy: null`.*
- All three sensors are excluded from the Recorder. History of resolved notices, if a surface
  wants one, is a bounded list in the hub (last 50), not the Recorder.

## What the manifest gains

Five additions, each optional, each checked by the catalog tests.

**1. Quantities.** `quantities/<id>.yaml`: the measurable things components talk about, so two
components mean the same by `pm2_5`. Fields: `id`, `units`, Home Assistant `device_class`, names.
First set: `temperature`, `humidity`, `co2`, `pm2_5`, `voc`, `nox`, `noise`, `illuminance`,
`power`, `soil_moisture`, `wind`. Ids match `schemas/frame-assistant-metadata.schema.json`; as
there, `voc` and `nox` are the sensors' indices, not concentrations, and the quantity says so.

**2. What an entity means.** Entries of `provides.entities` and `consumes` gain optional
`quantity` and `subject` (`{id: "sensor.<air>_carbon_dioxide", quantity: co2, subject: room}`). `provides`
and `consumes` get a schema; today they are an untyped object and an untyped array.

**3. What a kind of device does.** `kinds/<id>.yaml` gains `activity` (how a running device shows
in Home Assistant: an entity state, or power above a value) and `effects`:

```yaml
id: 3d-printer
match:
  - {integration: [bambu_lab, octoprint, moonraker, prusalink], certainty: found}
activity:
  - {entity_domain: sensor, entity_names: ["*print_status*"], states: [printing, running]}
  - {quantity: power, above: 60}
effects:
  - {quantity: pm2_5, direction: up, scope: room, onset_minutes: [5, 30], basis: typical}
  - {quantity: voc, direction: up, scope: room, onset_minutes: [5, 30], basis: typical}
  - {quantity: temperature, direction: up, scope: room, onset_minutes: [20, 90], basis: typical}
  - {quantity: noise, direction: up, scope: room, basis: typical}
```

An effect is what the catalog expects, not a fact about a home. `basis` is `typical` (true of the
kind in general) or `measured` (seen in a tested home, with the release it was seen in). A home
confirms or refutes each one from its own history; that part belongs to the knowledge-base design.
The `3d-printer` kind is new; the ramka's `status.printer` input and the energy `loads` already
describe a printer's run and are its first match source.

**4. What counteracts it.** A lever is something that moves a quantity. An action in
`assistant-actions.yaml` gains `influences` (`awnings.extend`: `{quantity: temperature, direction:
down, scope: room, when: sun}`); a kind can declare a manual lever, one a person operates and a
sensor observes (a new `opening` kind for window and door contacts: `{quantity: co2, direction:
down, scope: room}`, `{quantity: humidity, toward: outside}`). The Home Status airing suggestion is
this relation written by hand for one window.

**5. The notices a component emits.** `notices: {version: 1, definition: notices.yaml}` beside
`assistant` and `assistant_actions`. Per kind: `id`, `class`, `subject`, the severity it can take,
its attention ceiling, the fact roles with their quantities, reason codes, actions, default
`expires` and `stale_after`, and the translation keys. A surface and the hub read this to know a
kind before the first notice of it arrives; the catalog test checks that every emitted example
validates against it.

With 2 to 4 a tool can compile a home's graph from its lock, inputs and snapshot: rooms, the
devices in them and their kinds, the sensors and what they measure, the effects expected of each
device, the levers in reach. `domosenso graph` writing `domosenso/home-graph.json` is the natural
shape; it is specified with the knowledge base, not here.

## Keeping it in step with the components

Added on the maintainer's instruction: components change, and a description of what they tell
people that nobody has to keep true will be wrong within a few releases. Six rules, each enforced
by a check rather than by attention.

1. **One place per fact.** A kind is declared once, in its component's `notices.yaml`. Its
   translations, its examples, its legacy attention mapping and its line in the catalog index
   (`tools/catalog_index.py`) are checked against that file or generated from it. Nothing about a
   kind is typed twice.
2. **Every reference is checked.** A fact's quantity must be measured by an entity the same
   manifest lists under `provides`, `consumes` or `upstream` with that quantity. A `run` script
   must be in the component's own `provides`. An `action` of another component must exist there
   and the component must list it under `consumes`, as the catalog already demands for entities.
   So a component that renames an entity or drops an action fails the catalog check in every
   component whose notices relied on it, and both are changed in one pull request.
3. **A kind is a contract surface.** Each kind carries `stability` (`stable`, `additive-only` or
   `experimental`) and a `revision`, like an assistant capability. The release preflight compares
   a component's kinds with those at its last release tag (`<component>/<version>`). Removing a
   `stable` or `additive-only` kind, changing its class or subject, raising its attention
   ceiling, lowering its `stability` to `experimental`, removing a severity, a certainty, a reason,
   a fact role or an action, changing a text key, a fact's quantity or the legacy attention key,
   or, on an action kept, changing its `type`, `action`, `run`, `page` or `sheet`, weakening its
   `confirmation` (`confirm` to `none` or absent), removing an answer option or changing an
   option's `label_key` needs a higher `revision`, a
   version bump and an `UPGRADE.md` entry that names the kind; a removal also needs the one-version
   bridge of `docs/COMPATIBILITY.md`. Adding a kind, a reason, a fact or an action needs none of
   that, and neither does raising `additive-only` to `stable` or `confirmation` from `none` to
   `confirm`.
4. **A home knows which kinds it has.** Rendering writes one index of the kinds of the installed
   components, with their versions from the lock; the hub and every surface read it. `update`
   rewrites it, so a removed component's kinds leave with it. A notice of a kind the index does
   not have is dropped and logged, never drawn half-understood. `verify` reports a producer in the
   running Home Assistant whose kinds differ from the index. (Built with the hub, piece 2.)
5. **The format has a version.** `notice: 1`. A consumer ignores fields it does not know, so
   additions need no coordination between a producer and the surfaces. A consumer drops and logs a
   notice or a receipt that carries an enumeration value it does not know (class, status, severity, attention, certainty, subject type, action type, action style, confirmation, action state status, response), as it does a
   notice of an unknown kind. A breaking change is
   `notice: 2` with the old shape served beside it for one version.
6. **Agents are told.** The skills an agent follows when it writes a component spec, adds a
   component or checks a home's upgrades gain a "Notices" step: what the change tells people, which
   kinds it adds or alters, and the revision. A spec without that section is incomplete.

## Today's sources as notices

| Source | class | severity | attention | notes |
|---|---|---|---|---|
| CO2 over a room's limit | condition | warning | glance | `open` air page |
| Official weather warning | condition | from the warning's level | glance | `expires` from the feed |
| Wind strong or gale | condition | warning | glance; interrupt with awnings out | `act` awnings.retract |
| Plant below its moisture | condition | info | glance | grouped: "3 plants need water" |
| Contact open past its limit | condition | info | glance | |
| Charger, battery, screen client | condition | warning | glance | also forwarded to `alert_notify` |
| Timer running | activity | info | glance | `due` its end; the pill |
| Timer finished | reminder | info | alarm | producer `timers`; needs the bridge, as the alarm does today; `acknowledge`, `act` +1 min as a `run` script |
| Dishwasher running / finished | activity / event | info | silent / glance | duty claim as a `run` script |
| Dishwasher finished with rinse aid low | condition | info | glance | today's `dishwasher` attention item |
| Print running / finished | activity / event | info | silent / glance | `progress` where the integration gives it |
| School departure | reminder | info | interrupt | `due` the departure; travel and clothing in `vars` |
| Airing suggestion | suggestion | info | interrupt when someone is near | `facts` CO2, trend, window; snooze 15 min |

## Order of work

Three pieces, each a pull request of its own in the catalog, then the consumers.

1. **Contract.** `schemas/notice.schema.json`, `schemas/notices.schema.json` (the manifest file),
   the quantities, the typed `provides` and `consumes`, fixtures and a validator in
   `tools/check-all.sh`, the reference checks and the release comparison of "Keeping it in step".
   No behaviour changes.
2. **Hub.** The `notices` component: union, policy, receipts, the response event. Staging scenes
   for each class.
3. **First producers, in their domain.** *Amended 2026-12-11 by the maintainer's ruling
   ([SPEC-078](../../../.ai/specs/SPEC-078-2026-12-11-notices-first-producers.md)); it replaces the
   former items 3 (the ramka emits every attention item first, with its own limits) and 3a (the domain
   components take over later).* The component that owns a measurement and its limit raises the
   notice: climate-air the CO2 of a room, plants a dry plant, weather the warning and the wind level.
   The ramka raises only its own kinds (charger, contact open past its limit, dishwasher rinse aid)
   and Ramka NG's alert centre reads the hub. The attention sensor stays as it is for homes without
   the hub. `timers`, the ramka's health conditions and the classic Ramka reading the hub follow.
4. Kinds: `activity`, `effects`, levers, the `3d-printer` and `opening` kinds.
5. Outside the catalog: the Frame bridge as producer and consumer; the knowledge base; the
   assistant.
   *Added 2026-12-14:* the direction agreed for it is recorded in domosenso-frame-ha,
   [The home's assistant](https://github.com/zerostorypoints/domosenso-frame-ha/blob/main/docs/superpowers/specs/2026-12-14-home-assistant-design.md).

Both installations of a home (the NAS and the standalone tablet) get the same components; the
standalone tablet's hub runs in its own Home Assistant.

## Open question for the maintainer

The CO2 limit exists twice: the ramka's `input_number.<p>_air_co2_high` drives today's attention
item, and climate-air has `input_number.climate_air_<reading>_{fair,poor}`. When climate-air
becomes the producer (3a), either its `poor` limit becomes the one limit and the Ramka's Air
setting turns into a view of it, or both stay and the notice follows climate-air's. The first
matches the shared-home-metadata design ("household settings: domain helpers for air thresholds")
and is what I would do; it can change when an alert fires in a home whose two values differ.
The same question exists for plant moisture. It does not block pieces 1 to 3.

*Answered 2026-12-11 ([SPEC-078](../../../.ai/specs/SPEC-078-2026-12-11-notices-first-producers.md)):
both limits stay and the notice follows climate-air's `input_number.climate_air_co2_poor`; the dry
plant notice follows the plant's own `min_moisture`. The Ramka's Air page still colours by its own
helper. A home that changed one CO2 value sees the pill at the other.*

## Decisions that are mine, for review

- The name `notice`, and `notices` for the hub component.
- Six classes; a daily summary is a view, not a class.
- Severity in three steps and attention in four; a `hypothesis` never above `glance`.
- Receipts are per home, not per person or per screen. `person` is recorded when known.
- The carrier: template sensors per producer and one hub, not MQTT and not a custom integration.
- Free text allowed only with `facts`, for producers that compose sentences.
- Effects live on kinds, levers on actions and kinds, notice kinds on components.
- Notice strings are bundled per language at render time; the hub does not translate.
- `act` has two forms: an assistant action (bridge only) or a script of the producing component.
- The hub decides home-wide policy; a surface decides by presence and reports `presented`.
- The ramka is the first producer of what it computes today; domain components take over later.
  *Amended 2026-12-11 ([SPEC-078](../../../.ai/specs/SPEC-078-2026-12-11-notices-first-producers.md)):
  the owning components produce from the start; see "Order of work".*
- `occurrence` distinguishes repeats of one notice.

## Left to the builder

- The template structure of the producer and hub sensors, and how the hub discovers producers.
- How receipts are stored across restarts and bounded.
- The exact helpers of the policy and their settings-page rows.
- Schema details not fixed above (string lengths, id patterns, limits on list sizes).

## Prior art consulted

Read on 2026-12-10 from the primary documentation. What each contributed:

| System | Taken from it |
|---|---|
| OASIS CAP 1.2 | urgency, severity and certainty as independent fields; `expires`, without which every recipient invents a policy; update and cancel by reference (`supersedes`) |
| Apple notifications and Live Activities | interruption level apart from relevance; a stale date; ended by the source versus dismissed by the person, where dismissal does not cancel the activity; a 0 to 1 relevance score |
| Android notifications | importance owned by the user per channel, apart from the category (alarm, reminder, progress, recommendation); timeout; a short text for a chip; no custom layouts in live updates; "do not repost what the user dismissed" |
| Home Assistant Repairs and companion notifications | translation key plus placeholders; severity steps; delete by the source versus ignore by the user, where ignore survives a re-create; `tag` replacing in place; `timeout` because a cleared event is not guaranteed |
| Web Notifications API | `tag` and a separate `renotify` |
| Matter Messages cluster | the nearest standard to this use: priority, start time and duration, up to four responses, confirmation required, a spoken flag, and a reply that also states a preference for future messages (our `mute`) |
| Adaptive Cards, schema.org Actions | declared actions with a style and a returned status (pending, completed, failed) |
| Alexa Proactive Events | reference id plus timestamp for idempotent replacement; a daily cap per source; schemas instead of free text |
| ActivityStreams 2.0 | a question with closed options |

Not found anywhere in the systems read: evidence attached to an item. Only CAP has certainty, and
no consumer system exposes the readings behind a suggestion. `facts` and `because` are this
design's own, taken from what Home Status already does with its reasons.

Links: [CAP 1.2](https://docs.oasis-open.org/emergency/cap/v1.2/CAP-v1.2-os.html) ·
[Apple interruption levels](https://developer.apple.com/documentation/usernotifications/unnotificationinterruptionlevel) ·
[Live Activities](https://developer.apple.com/documentation/activitykit/displaying-live-data-with-live-activities) ·
[Android channels](https://developer.android.com/develop/ui/views/notifications/channels) ·
[Android live updates](https://developer.android.com/develop/ui/views/notifications/live-update) ·
[Home Assistant Repairs](https://contributors.home-assistant.io/core/integrations/repairs/) ·
[companion notifications](https://companion.home-assistant.io/docs/notifications/notifications-basic) ·
[Notifications API](https://notifications.spec.whatwg.org/) ·
[Matter Messages cluster](https://github.com/project-chip/connectedhomeip/blob/master/src/app/zap-templates/zcl/data-model/chip/messages-cluster.xml) ·
[Adaptive Cards universal actions](https://learn.microsoft.com/en-us/adaptive-cards/authoring-cards/universal-action-model) ·
[Alexa Proactive Events](https://developer.amazon.com/en-US/docs/alexa/smapi/proactive-events-api.html) ·
[ActivityStreams 2.0](https://www.w3.org/TR/activitystreams-vocabulary/)
