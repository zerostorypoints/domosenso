# knob: upgrade notes

Newest first. Each entry says what changed and what a home that already runs the component has to do.
Each entry carries the integration and firmware pairing of its version.

## Unreleased (protocol v2)

The sofa remote (SPEC-059 amendment 20): a launcher of apps in place of the menu, one gesture
grammar, and a battery indicator. The firmware and `domosenso_knob` move to protocol v2
**together**: a knob on v2 with an integration on v1 (or the other way round) shows "Update the
integration". The release numbers are the owner's call; until then both read "unreleased".

| knob (firmware) | protocol | domosenso_knob |
|---|---|---|
| unreleased | v2 | unreleased |

What a home that runs 0.1.0 has to know:

1. Update both: the component (`domosenso update knob`, then deploy: the card and the package) and
   `domosenso_knob` from HACS (restart), then flash the device file over the air.
2. **Start view:** the old values (the menu's modes) read as `last` (Last used). Choose the start
   view again on the settings card if it was something else.
3. **Battery entities:** `binary_sensor.<knob>_charging` is replaced by
   `binary_sensor.<knob>_on_charger` (on USB, or the rail rising; the knob cannot see charging)
   and `binary_sensor.<knob>_probably_full` (3 h on the charger: an estimate). Move automations
   on the old id to the new ones, and remove the old entity if Home Assistant keeps it as
   unavailable. `sensor.<knob>_battery` is **unknown while on the charger**.
4. **Hello:** the knob says `hello` on each Home Assistant connection (and once more 5 s later);
   the integration answers with the model, the settings and the values. Nothing to do.
5. **Quick actions are now the Shortcuts app**: the room's quick actions, then the apartment's.
6. **Media follows only the room's player.**
7. **Light:** its zones and the scene used when turning on are set on the settings card.
8. **Battery life (amendment 21):** the radar link wakes the screen only when someone comes back
   (the sensor off for 5 minutes or more) and switches it off after 5 minutes of absence; Wi-Fi is
   in modem sleep while the screen is dimmed or off; the display sleeps while the screen is off.
   *Wi-Fi off after* defaults to 15 minutes: a knob whose setting was never changed now switches
   Wi-Fi off after 15 minutes; set it back to 60 on the settings card to keep the old behaviour.
9. **Light sleep (amendment 22):** with the screen off and the knob off the charger, the processor
   light-sleeps; a turn or a touch wakes it. Nothing to do but flash the new firmware (`ui.yaml`
   gives `knob_ui` the new `ring:`, the LED ring it switches off for a light sleep).
10. **Low battery (amendment 23):** Battery low at 25 % (20 before, clears above 35 %), the
    power-down at 15 % (10 before): an automation that notifies on Battery low fires earlier. Low
    reached while asleep switches Wi-Fi on for 2 minutes to report it. Low and off the charger,
    Wi-Fi transmits at 15 dBm at most. A charger is seen within 10 s by the rail's jump; after a
    boot at 4.0 V or more the percentage waits 10 minutes. The CPU runs at 160 MHz awake (240
    before). A new diagnostic entity, **Last reset**.
11. **Screen app (amendment 24):** a launcher app that drives a screen with the screen contract
    (the Ramka's `sensor.<prefix>_screen`, SPEC-026): a turn chooses its page (sent after 0.2 s of
    rest) and pauses there, a tap pauses or resumes, a swipe steps the page's views. Needs the Ramka
    with the contract and the integration with the Screen app; flash the new firmware. A new
    select, **Screen** (Automatic, None or a screen), on the settings card; the start view may be
    `app:screen`. The app sits before Home, so a saved "last" view opens the launcher once.
12. **Calm launcher (amendment 25):** ring icons white, dimmed grey for Media paused or off and
    Light off; only the highlighted entry takes its app's colour. Media's preview shows the state and
    the volume only. Flash the new firmware.
13. **One Screen app per screen (amendment 26):** every screen with the screen contract (the
    Ramka, the media screen from media-screen 0.4.1) is its own app on the ring, named by the
    screen, in its own colour (Ramka purple, media screen pink, any other teal), at most 3. The
    **Screen** select becomes a switch per screen, `switch.<knob>_screen_<prefix>`, on by default;
    the select's choice is carried over once (None: every screen off; a chosen screen: the others
    off) and the select is removed. The start view may be `app:screen:<sensor>`; a saved
    `app:screen` is the first Screen app. Room now sits before the Screen apps. Update the
    integration first: until the knob is flashed it keeps one Screen app (the first screen); then
    flash the new firmware. A saved "last" view opens the launcher once.

## 0.1.0: first release

The first release: the prototype and step 2 together (SPEC-059). The menu (hold anywhere) and its
modes Rooms, Climate & air, Media and Lights; the input and scene wheels; quick actions; the room
summary on the carousel; the settings dashboard `knob-settings.<lang>.yaml` with
`custom:knob-settings-card`; the integration's per-room store and the radar link;
`sensor.knob_home_rooms` from the home inputs; three display states (active, dimmed, off after
`number.<knob>_off_after`, default 60 s, 0 = never; SPEC-059 amendment 17); Wi-Fi off after
`number.<knob>_wi_fi_off_after` minutes without input (default 60), controls blocked while not
connected, and Bluetooth disabled (amendment 18).

A new home follows the README's "Install". A home that ran a development render of the knob before
the tag:

1. `domosenso update knob --to 0.1.0` (or `render knob` from the tag), then deploy: the dashboards,
   the card and the package come from the tag.
2. Install `domosenso_knob` 0.1.0 from HACS in place of a copied development version, and restart.
   A store from the prototype is migrated on the first start: `text.<knob>_quick_actions` is moved
   into the integration's store and removed. The number entities keep their values.
3. Flash the device file over the air, so the remote package is the tag's
   (`...knob.yaml@knob/0.1.0`).
4. Register the settings dashboard (README, "Register the settings dashboard") if the home has not.

### Integration and firmware pairing

The firmware (this component, flashed from the device file) and `domosenso_knob` (HACS,
https://github.com/docere-priv/domosenso-knob) pair by protocol version, not by release number. Keep
both on a pair from this table; a mismatch shows "Update the integration" on the knob.

| knob (firmware) | protocol | domosenso_knob |
|---|---|---|
| unreleased | v2 | unreleased |
| 0.1.0 | v1 | 0.1.0 |

Within protocol v1, keys are only added: an older firmware ignores what it does not know, and a
firmware without a key from the integration falls back (without `modes`, the menu offers Rooms
only).

"Allow the device to perform Home Assistant actions" is not needed; a home that turned it on may
turn it off.
