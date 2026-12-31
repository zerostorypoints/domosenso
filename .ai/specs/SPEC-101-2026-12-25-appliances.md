# SPEC-101 The appliances component and its view in Ramka NG

Status: approved 2026-12-25 by the owner. Amended 2026-12-26 with what the owner asked for since: speakers, the whole home
with its row of rooms, the power line and the course, *Never* for Back to Ambient.
Base: built on `claude/ramka-energy-page` at `ac36e304` (pull request 550, merged into `main` since), whose rail, registry and
package template the page also touches.

## Intent

Somebody in the kitchen sees from across the room whether the washing machine, the dryer and the dishwasher run,
what they do, since when, when they end, and whether laundry waits. The controls are at hand, without starting or
stopping anything by brushing the screen. The view catches the eye: the machines look like real objects and move
like them.

It works for any home, screen and vendor.

## Goals

1. A page `appliances` in Ramka NG and an Ambient screen of the same name, in the design's own language (looks,
   night and day, tokens, sheets, rail).
2. Realistic washer, dryer and dishwasher whose motion always matches the reported state; each recognised at a
   glance, also at rest.
3. Everything the integration offers: state, phase, start, end, time left, program, temperature, spin, door;
   start, pause, resume, stop, program, temperature, spin and delayed start.
4. No command from an accidental touch.
5. The user of each screen decides whether and how the view comes by itself.
6. Honest: what is not reported is not invented.
7. Machines are shown where they stand: one view per room, and a whole home that keeps the rooms apart.

## Non-goals

Ovens and other kinds (see "Later kinds"); merging with Ramka's dishwasher view (SPEC-093: who unloads, needs a smart dishwasher; it
stays as it is); energy use per run; phone messages; statistics; waking a dark screen; a second art style.

## Failure even if it works

A machine turns on screen while it stands, a tap starts a wash, a guessed phase or time is shown as fact, or the
view is too heavy to stay on all day.

## What real cycles show

| seen | so |
|---|---|
| A machine reports running long before and after any phase; a phase may stay after the end | The state decides. A phase counts only while the machine runs. A missing phase is normal |
| After its end a machine goes back to ready or idle while the door stays shut | "Done" is remembered until the door opens; the vendor's state does not hold it |
| A machine that wakes up may say the cycle has ended before any run | "Done" follows only a run that was seen |
| A dryer loosens the load for minutes and still says running | Loosening counts as done, with its own motion |
| A restart of Home Assistant makes a machine unavailable for a moment during a run | The start time survives it |
| The end time may never have a value | The view must look complete without it |

## Placement test

1. Home Assistant shows each machine's entities and can press their buttons. It keeps no "done, not yet emptied",
   no start of a run over a restart, nothing for a machine known only by its power, and no view readable across
   a room.
2. Any home with a washing machine needs the same: a component.
3. Machines, entities and vendor words are the home's inputs.

## Approaches

The picture (the owner chose the first):

| approach | trade-off |
|---|---|
| **Still pictures in layers, motion in code** | always matches the state, small files, day and night; less like film |
| A video loop per state | most like film; a dozen heavy files, visible seams, hard on a day card |
| A live 3D model | full freedom; most work, heaviest on a wall tablet |

Where the logic lives:

| approach | trade-off |
|---|---|
| All in Ramka, reading the vendor's entities in the browser | fewest parts; a reload or restart forgets when a run began and that laundry waits, every surface repeats the rules |
| **A component `appliances` with one tidy sensor per machine, which the page reads** | rules exist once, testable without a browser, usable by other surfaces; one more component to install |
| Extend `sensor.energy_appliances` (SPEC-100) | knows running and finished already; a home without energy data would need energy for its washing machine, and controls do not belong there |

## Devices and integrations

- A smart machine with an integration that offers a state entity. Default words: those of Home Assistant's Electrolux
  integration (core, `ha_min` 2026.9), set up by a person with their own key.
- Or any machine on a plug or meter that measures power: rated for 16 A continuously, with a local connection,
  where the socket can be reached; otherwise a meter module fitted by an electrician.
- Optional: a contact sensor on the door.

## Part 1: component `appliances` 0.1.0

### A device is ours, its sources are mapped

Every device is one abstract entity of ours, `sensor.appliances_<id>`. The inputs map it to whatever the home has: an
integration of its own, a plug that measures power, a contact sensor, single sensors of other makers. Ramka and
anything else reads only our entity and never learns the brand. So a plain dishwasher on a plug can later become a
smart one, or a smart washer get a power meter, by changing lines of input; views, names and automations stay.

- **State** comes from one source: `state` (an integration) or `power` (a plug).
- **Readings** can be added to any device, from any other one: `readings`, for power, energy, temperature, humidity and
  water, each a sensor. They are shown, and change nothing about the state. Our entity names them and does not
  watch them: the view reads their values, so no history is written twice.

### Inputs

```yaml
appliances:
  - id: washer                 # a slug
    kind: washer               # washer | dryer | washer_dryer | dishwasher
    label: Washing machine     # optional; else the kind's name in the screen's language
    state: sensor.washer_state
    states:                    # vendor's words -> ours; the default knows the Electrolux integration's
      running: [running]
      paused: [paused]
      delayed: [delayed_start]
      ended: [end_of_cycle]
      ready: [ready_to_start, idle]
      "off": ["off"]
      error: [alarm]
    phase: sensor.washer_phase            # optional, as all below
    phases: {wash: [wash], rinse: [rinse]} # prewash, wash, rinse, spin, drain, steam, dry, cool, anticrease
    ends: sensor.washer_end               # timestamp
    starts: sensor.washer_start           # timestamp of a delayed start
    door: binary_sensor.washer_door
    program: select.washer_program        # select, or a sensor when it can only be read
    temperature: select.washer_temperature
    spin: select.washer_spin
    delay: number.washer_start_delay      # how long from now; unit s, min or h, limits and step are the entity's
    remote: {entity: sensor.washer_remote, allowed: [enabled]}
    buttons: {start: button.washer_start, pause: button.washer_pause, resume: button.washer_resume, stop: button.washer_stop}
    refresh: true                         # ask the device every 5 min while it runs
    readings: {power: sensor.washer_plug_power, energy: sensor.washer_plug_energy}  # power | voltage | current | energy | temperature | humidity | water
    area: laundry_room                    # an area id; else the Area Home Assistant has for the machine
```

Required are `id`, `kind` and one of `state` and `power`; of a speaker `id`, `kind` and `player`. Two machines of one kind are fine. An empty list is valid.

A list given under `states` or `phases` replaces the default list of that one word; the others keep theirs. One
vendor word stands for one of ours. `render` refuses: an id that is no slug or is there twice, an unknown kind or
key, both or neither of `state` and `power`, an entity id that is none, `delay` outside `number`, a button outside
`button`, an unknown role in `readings` or one that is no `sensor`, an `area` that cannot be an area id.

**A machine that is not smart** gives its power instead of `state`, from a plug or a meter of its own:

```yaml
  - id: dishwasher
    kind: dishwasher
    power: {entity: sensor.dishwasher_plug_power, above: 10, start_after: 0.1, end_after: 15}   # W, minutes, minutes
    door: binary_sensor.dishwasher_door   # optional: a plain contact sensor
```

(Since appliances 0.13.0 the starting values go by the kind: a coffee machine and an oven begin once one spell above the limit has brought `start_energy`, so that a large jump counts within seconds and a pulse that keeps warm does not; an oven and a cooker end the sooner the shorter they worked, and what cooks tells by default whether it is switched on. `power.signal` names an entity whose `on` begins a run at once, for a machine that the power tells too late.)
It runs once the power has been above the limit for `start_after` (default 0.1: 6 s), and has ended once it has been below
for `end_after` (default 15): a dishwasher draws almost nothing for minutes between heating and while it soaks or
dries. `since` is the first moment above the limit and `finished` the first of the quiet spell that proved to be the
end, not the later moments at which that was certain. The unit is W; a reading in kW is converted, any other unit or
word is no contact. States are only `ready`, `running`, `done` and `offline`, and `off` with `on_above` (at that power or less it is switched off): power tells no phase, no end
time, no pause and no fault, so none is shown, there are no controls, and `render` refuses the keys for them. The
view never offers to switch the plug: that would cut a wash in the middle. `power` works for any kind, and takes
`area` and `readings` like any other machine. Its sensor is shown as `readings.power` unless another one is named there.

**A speaker** (`kind: speaker`) is simply on or off: no run, no end. It needs `player`, a `media_player`, and takes `label`, `area`
and `readings`; `render` refuses every other key, and `player` on a machine. Its sensor says `playing` (also while it buffers),
`paused`, `off`, `offline` (unavailable or unknown, at once), and `ready` for any other word. It has `player` and lacks the attributes
of a run, the door, `remote`, `controls` and `memory`. Title, source and volume are read at the player: here each song would be
a row in the history.

### Provides: `sensor.appliances_<id>` (stable; attributes additive-only)

State, one of: `off`, `ready`, `delayed`, `running`, `paused`, `done`, `error`, `offline`; of a speaker
also `playing`, see above.
Attributes: `component: appliances`, `id`, `kind`, `label`, `phase` (`prewash`, `wash`, `rinse`, `spin`, `drain`,
`steam`, `dry`, `cool`, `anticrease` or null), `since`, `ends`, `starts`, `finished` (ISO times or null), `door`
(`open`, `closed`, null), `door_entity` (the entity id given as `door`, or null; since 0.4.0, so that a surface that lists the home's doors can leave a machine's out), `contact`, `powered` (switched on: true, false, or null when that is not known; of a plug with `on_above` true through a whole run, also in a quiet spell without power), `remote` (true, false, null), `controls` (the entity ids given, by role), `readings` (the same for `readings`, `{}`
without; of a plug at least its `power` when that is a `sensor`), `area` (area id or null), `area_name` (or null), `order` (the place in the inputs).

**Where a machine stands.** `area` in the inputs, else the Area of its `state` or `power` entity, which is its device's
Area when the entity has none. For a machine known by a plug it is the plug's. The component resolves it, so the rule
exists once; a machine moved in Home Assistant, or an Area with a new name, is there within a minute, and a machine that is
away keeps its Area. No Area is null for both. So is an `area` of the inputs that Home Assistant does not know: the
entity's Area does not stand in for it, because a wrong id is a mistake a person must see.

`remote` is true when the word of `remote.entity` is in `allowed`, false for any other word and
while the entity is unknown or unavailable, and null without the input: a lock nothing is heard of is shut.

Also `automation.appliances_refresh` (additive-only). Consumes no other component's entities.

### Rules

1. **Run.** Begins when the vendor's state becomes running and no run is open. `since` is that moment; it survives
   pauses, a fault, loss of contact and a restart. A run closes when the vendor's state is a real one other than
   running, paused, delayed or error; only after that can the state alone begin the next. A fault without an open run
   opens none. A pause opens one only when nobody watched before it (the first word ever, or the first after a loss of
   contact or a restart), and never after a delayed start or while the state is `done`.
2. **Done.** From an open run: the vendor says ended, or the phase counts (rule 4) and is `anticrease`. `finished`
   is that moment. It stays `done` whatever the vendor says next, also without contact, until the door opens, a new
   run begins, or 12 hours pass. The door counts only if it was seen closed since the run began: if it then stands
   open when the machine says ended, the laundry is taken care of and the state is `ready` at once. A door that was
   never seen closed proves nothing, and `done` ends after 2 hours, as without a door entity. Unavailable is
   neither closed nor open. A machine known by its power has no word for ended:
   the end of its run is the end, and a door opened in the quiet spell that proves to be the end (seen closed before)
   means emptied: the state is `ready` once the end is certain. If the power comes back, that is forgotten. Running that goes on after done is the tail of the same load and changes nothing,
   unless a working phase (not `anticrease`) newly arrives: that is a new run.
3. **Ended by hand.** From a run, a pause or a fault straight to ready or off, with no ended in between: not done.
4. **Phase** counts only when its entity changed after the run began; what it held before is left over from the
   last load. It is null otherwise, and whenever nothing runs, except for the loosening after done. A word that no
   list knows is null and is logged once. The price: two loads whose phase never changes between them show
   "running" without a phase in the second. When contact is lost, or only the phase entity is away, the last phase holds
   for up to 2 minutes. A phase entity that is away from one run to the next brings back nothing new: the last word it
   gave is the one left over.
5. **Ends** is taken while the machine is running, paused, delayed or at fault, not while it is away, when it is later than `since`, and kept until the run closes, also once it has passed; the page
   compares it with the clock. `starts` only while delayed.
6. **Offline** when the state entity is unavailable for over 2 minutes; until then the last state holds. `done`
   wins over offline. The attribute `contact` (true or false) tells the loss in every state. When contact returns,
   an open run goes on if the machine still runs, and is done if it says ended. If it is ready or off by then, it
   is done when `ends` was known and has passed, else ready: nobody saw how it ended. `finished` of a run found done
   is `ends` when it is known and has passed, else the moment of return. An unknown word is no return yet. A machine known by its power
   keeps its run instead, and `end_after` counts anew from the return, also after a start of Home Assistant: a quiet
   spell and an end look the same. Without a run `start_after` begins anew. A loss of up to 2 minutes changes nothing in
   the counting, but only a reading begins or ends a run.
   A start of Home Assistant is a loss of contact too, however short. The sensor sees it by itself, by the moment it was
   last written against the moment it remembers: an entity may report before Home Assistant says that it has started.
   So is a jump of the clock (a time server heard late, a suspended host): a pass over 150 s after the last one, or
   over 5 s before it, was not watched.
7. An unknown state word keeps the last state and gives one log line with the word. If it is the first word ever, the
   state is `offline` with `contact` true.

`refresh` works as in `energy` (one automation, only while a listed machine is running; a changed attribute is no reason to ask). A home that lists a machine in both keeps it
on in one place.

## Part 2: Ramka NG

### Input

`appliances: true` in Ramka's inputs, as `energy: true`. The page finds every `sensor.appliances_*`. The rail gets
one entry after Energy: the space, or with more than one the home, with the most urgent of their dots.

### Spaces

Laundry and kitchen are different places, and homes differ: a laundry room of its own, a washer in the bathroom, a
washer in the kitchen. So a view shows the machines of one Area of Home Assistant, as `area` of their sensors says.

- **No Area:** the machine stands in a view "Unassigned" (de "Nicht zugeordnet", pl "Nieprzypisane"), always the last.
  Nothing is guessed from its kind. That onboarding
  names such machines and proposes to set their Area in Home Assistant is **not built yet**: no skill does it.
- **Title:** the Area's name, always. (Until ramka 0.74 a space with only washers and dryers was "Laundry"; people looked for the
  room they know and did not find it.)
- **Order:** by the first machine in the inputs. A space without machines does not exist.
- A screen shows all spaces; `appliance_areas` of a screen in the inputs narrows that. A kitchen tablet can so show the
  laundry.

| home | views |
|---|---|
| washer and dryer in the bathroom, dishwasher in the kitchen | Bathroom, Kitchen |
| a laundry room, dishwasher in the kitchen | Laundry room, Kitchen |
| washer and dishwasher in the kitchen | Kitchen, with both |

### Kinds, built and later

| type | devices | what it has |
|---|---|---|
| with a run | washer, dryer, dishwasher; later oven, coffee machine, cooking machine | start, end, done: the rules of part 1 |
| simply on or off | speaker; later air conditioning, TV, fridge | on, off, offline and what it is doing; no run, no end |

Each device of the second type gets its own short rules in this component when it is built, as the speaker has in part 1. It
gets no second set of controls beside the page Ramka already has (music, climate). Kept open: a *kind* is one entry in a table
(picture, motion, lines of text, what counts as active, what a tap opens); page, spaces, Ambient and takeover know no kind
by name, and read nothing but `sensor.appliances_*`.

### The Dashboard page

- The page header, Ramka's own: the title, one sentence that sums up what the machines do ("the washer rinses, the
  dryer stands still") and the clock.
- Two machines, landscape: side by side, each a card with its name and state, the picture with the texts beside it
  (phase, time left, end, since) and one line of program, temperature, spin or door.
- One machine: the picture on the left, the texts large on the right. Three: side by side, the texts under the
  picture. Four or more: see "One screen per space". Portrait: one above the other.
- A thin line of progress from `since` to `ends` shows only when `ends` is known.
- The largest text is what matters now: time left while it runs with a known end, else the phase or the state.
- The time left counts down in the browser. Past its end and still running: "any moment now".
- What a machine does not report leaves no gap and no dash.

### The whole home

With more than one space the page opens with all of them: a card per space in the order of the inputs, each machine a picture
with its words beside it, all of one scale and all large words of one size. Up to four machines move there, more stand still. Where
whole machines have no room each shows its telling part. A row of large buttons, the whole home and every space with what matters
most in it, stands above both the home and each space: the way in and back. A swipe goes round through the home and the spaces.

### The run so far

From the Recorder's history, nothing guessed. A machine with a power reading has a line of its power since the start, with the
most and the least it drew; an energy reading says what the run used. A machine without a meter shows its course: which phase
it told when, and what is left. Room for it decides: large for one or two machines in a space, small for more.

### One screen per space

The question a room answers is: what is here, what is on now, and in what state. So a space is always one screen with every device
of it, each with its picture; none is only a name, a number or behind a swipe. A swipe leads to the next space.

| machines in the space | what it shows |
|---|---|
| 1 to 3 | large, moving, as above |
| more | as the whole home: what works in large tiles, at most five; the others a list with their pictures. Nothing on: tiles of one size |

(2026-12-29: before, those at rest were tiles, names or a number. The owner saw fewer devices in a room than on the whole home.)

- A large tile, here and on the whole home: under the name what the device does; the watts; and in one row the numbers, each over its name (the end, else the start, and the cost of 24 hours; of a time only the hour, once).
  Lines of small text with several numbers in each could not be read from a distance, larger or whiter ones neither.
- At its foot, behind the words and in front of the picture, over the whole width, a quiet wave of the last 24 hours: when it ran, about how long, how much beside its other runs. No axis, no number; now is the right edge. Not in the list, so that the screen stays calm. (2026-12-30: the owner missed it, as Air and Climate have it.)
- Every machine opens its window with a tap and has a target of at least 44 px. Nothing changes its place under a finger.
- At most three pictures move, among more devices and on the whole home up to four.
- Ambient has a rule of its own with fewer words: up to three active large, more as tiles, the resting ones in one quiet
  line. A space takes one turn. No tile is without a picture: where the whole machine does not stand
  well beside or above the words, the tile shows its telling part: the round door with the laundry, the dishwasher's window. What a kind's telling part is, its geometry and the table of kinds say.

### The Ambient screen

One screen per space, with the same machines without small print, sized for reading across a room: picture, name, state or phase, time left
with the end. Machines that rest are smaller and dimmed beside those that work; if all rest, equal. With three, one
that works takes about half the width. A tap on a device opens its window over Ambient, with its controls where it has some; it closes
a minute after the last touch. A tap beside the devices leads to the Dashboard page.

### When it comes by itself

Per screen, in Settings: `input_select.<p>_ng_<s>_appliances_mode`

| option | Ambient |
|---|---|
| `list` (default) | only as the rotation list says: `appliances` can be put into it like any screen; it stands for every space of this screen, one after the other |
| `active` | a space joins the rotation while something in it is active |
| `takeover` | the space where something is active stands in for the screen on show, like the music |

On a screen that does not rotate, `active` leaves the view one swipe away, and Settings says so; `takeover` works
on every screen, also one without a room sensor. No mode switches the rotation on.

*Active* is delayed, running, paused, error, and done for at most 2 hours. A swipe leaves a takeover until a
machine's state changes (a new phase does not count). If the music or a second space takes over too, they alternate every 20 s.
The view never wakes or brightens a screen that is off or dimmed.

### Controls

A tap on a machine opens its sheet: the state, all readings, program, temperature, spin, delayed start, and one row
of buttons that fits the state:

| state | buttons | program, temperature, spin, delay |
|---|---|---|
| ready | Start | can be changed, unless `remote` is false |
| delayed | Pause; then Stop to cancel | read only |
| running | Pause | read only |
| paused | Resume, Stop | read only |
| off, done, error, offline | none; a sentence says what to do at the machine | read only |

- **Start, Pause, Resume and Stop work only when held for one second.** A ring fills round the button; letting go or
  sliding off cancels. A short tap only says to hold. With a keyboard, holding Enter or Space does the same.
- Program, temperature, spin and delay: a tap opens the list, a second tap chooses. A change is sent at once, as the
  integration works; nothing starts by it.
- After a command the button waits for the machine: up to 30 s "sent", then the new state, or that the machine did
  not confirm. An error Home Assistant returns is shown in the sheet. Never sent twice by itself.
- **Remote control off** (`remote: false`): the buttons give way to a sentence to switch remote control on at the machine,
  and program, temperature, spin and delay are read only. A `remote` entity without a value counts as off. The Electrolux integration
  (2026.12.3) refuses the buttons without it; some of its selects also take `not_safety_relevant_enabled`.
- Role not given in the inputs: that control is not there.
- **A screen that only shows:** `appliance_control: false` on a screen of `ng.screens` (default true). It sends a machine nothing,
  whatever the inputs name: no buttons, all settings read only, no sentence about remote control. It is asked first, before
  every command, and a screen whose configuration is not known sends nothing. It locks the surface, not Home Assistant.
- **Delayed start** is set only through an entity of the device (`delay`), in its own steps, shown both as the time
  until then and as the clock time ("Start in 2 h (16:30)"). Home Assistant does not play the timer itself: it could not tell that the door was opened or the machine
  switched itself off meanwhile. The official Electrolux integration (2026.12.3) shows a delayed start but cannot
  set one; a home with another integration that can names its number entity in `delay`.

## Part 3: pictures and motion

Generic design, no brand. Closed and open body of washer and dryer with a see-through glass, drum, laundry, laundry
in a ring, foam; the dishwasher with a window in its door and what is behind it. WebP with transparency, together at
most 1.2 MB; originals stay out of the catalog. Before release: the terms of the image model allow release under
Apache-2.0, and the README names how the pictures were made.

**Told apart at a glance.** Washer: graphite, thin chrome ring, detergent drawer. Dryer: graphite too, broad bright
silver ring, no drawer on top, a large filter hatch and a ventilation grille at the bottom. Dishwasher: graphite, flat door with a bar handle and a rectangular window. While they work, light
helps: teal water in the washer, amber heat in the dryer, white spray in the dishwasher.

**Open looks open.** The door swings far out to the left and shows its inner side, the drum behind it is lit and has
no reflection. Closed, the glass is darker and carries a reflection. The open picture needs room on the left: the
machine moves a little to the right for it. The dishwasher has no open picture in the first version; with a door
sensor the words say so. Its window is an invention, so that the machine is seen working.

Layers back to front: drum, laundry, water and light, body, reflection on the glass, digits on the machine's display
(time left, else nothing).

| state or phase | motion and light |
|---|---|
| off, offline | still, dim; offline also without colour and named |
| ready | still, the drum empty, soft light on the display |
| delayed | still; the display counts to the start |
| running, phase not known | calm even turning, no water, no heat |
| dishwasher running | spray arms turn behind the window with their jets, drops run down the glass, a light mist; the dishes stand still |
| dishwasher, dry | mist and drops behind the window, no spray, the arms stand |
| prewash, wash | the drum swings both ways with pauses, laundry lifts and falls, water and foam in the lower third |
| rinse | the same, clear water, no foam |
| drain | the level sinks, slow turning |
| spin | fast turning drawn as blur, laundry on the wall, the body trembles by at most 1 px |
| steam | slow turning, mist behind the glass |
| dry | slow turning, laundry falls, warm amber glow |
| cool | as dry, the glow fades to neutral |
| anticrease (done) | a short turn every 20 s, quiet light, "can be emptied" |
| done | still, steady light, "can be emptied" |
| paused | motion stops where it is, slightly dim; the pause mark pulses slowly three times, then stands |
| error | still, coral edge and text; with the door open the open picture in that light; laundry only if a run had begun |
| door open, not running and not offline | the open picture |

Changes blend over about half a second. The state is always in words too, never by colour or motion alone.

**Load.** Transforms for the pictures, one canvas at 30 frames a second at most for water, foam and mist. Nothing is
drawn while the page is hidden, the screen is off, a sheet lies over the page or everything stands still; only the picture in the device's own window moves there. Per screen a setting `motion`: `full`
(default), `calm` (turning only), `still`. If the drawing stays under 20 frames a second for 5 seconds, the screen
goes to `calm` by itself, and after 5 more such seconds to `still`; another choice in Settings, the tablet's waking or a
reload gives it back. The measure is a slow wall tablet. The system's reduced motion means
`still`. Water and foam are only used for washers, spray for dishwashers. If a picture does not load, name and state
remain.

## Artifacts and layers

`packages/appliances.yaml` (managed), rendered from `templates/`; `domosenso/appliances.inputs.yaml` (instance).

## Compatibility and notices

- A new component: no existing home changes until it adds it. Without `appliances: true` Ramka renders as before,
  byte for byte, but for two things in every Ramka NG: Back to Ambient has the choice *Never* (`off`), and an unknown key of
  `ng.screens` stops the render. Classic Ramka gets nothing.
- Texts in English, German and Polish.
- Versions: `appliances` 0.1.0, `ramka` the next minor one, with its `UPGRADE.md` entry.
- Notices: the change tells people nothing.

## Tests

1. Rules of part 1 replayed with a recorded washer and dryer cycle (times shifted) and with: cancel, pause, loss of
   contact (short, long, during a run, after done), restart, no phase, a phase left over from the last load, no
   door, two loads in a row, a moved machine and an unknown Area. A power curve of a dishwasher with long quiet spells gives one run, a short peak none.
2. The page with a fixture for every row of the motion table, night and day, landscape and portrait, one, two, three
   and four machines, long German texts. Screenshots are looked at.
3. Controls: a tap, a drag and a hold of 0.9 s send nothing; a hold of 1 s sends one command; remote off; a refused
   command; no confirmation.
4. Ambient: the three modes, with and without music, swipe away, dark screen.
5. An hour on a wall tablet: no growing memory, no heat, touch still quick.
6. In a home: one real wash and one real drying watched.

## Order of work

1. Component `appliances` with its rules, power included.
2. Page and Ambient screen with pictures and motion, without commands. First one machine turning on a slow tablet,
   before the rest is drawn. The release waits for all required pictures and their licence.
3. The sheet with commands, tried by a person standing at the machine, cancelling a delayed start included.
4. A dishwasher on its meter: one cycle recorded, limits set.
5. Release; a home takes it by tag.

## Open questions

- Whether the end time, rinse and spin arrive from an Electrolux machine while it runs (not verified).
- Whether the community integration's writable delay works on a given machine (not verified).

## Left to the builder

Exact sizes and spacing within Ramka's tokens, drawing technique for water, foam and mist, easing, file layout,
names of internal helpers, icons.
