# SPEC-073: Timer tile, one indicator and an alarm that is heard

- Status: approved 2026-12-08 (maintainer: every foreground frame rings with no designated frame; 5 min sound bound)
- Source: the maintainer, testing the shared timer (SPEC-031) on a standalone wall tablet running
  Frame Pilot and on the server's Ramka. Observed on 2026-12-08:
  - a running timer was shown three times on the controls page: Frame's native badge, Ramka's
    `timer-status-card` badge (the two overlapping in the bottom-left corner) and the core `tile`
    in the timers group;
  - setting a timer meant typing digits: the core more-info dialog (hh/mm/ss fields) from the tile
    or Ramka's badge, or a seconds field in Frame's technical controls panel from Frame's badge;
  - at the end of a 90 s timer nothing was heard and nothing was shown.
  Mockups approved by the maintainer on 2026-12-08 (four states of a tile, a single indicator, a
  full-screen alarm).
- Amends SPEC-031 ("Countdown, sound and reconnect"): the alarm target when no frame is
  designated, and the sound bound.

## Why nothing rang (verified from code and the tablet, 2026-12-08)

- Frame plays the timer alarm only on the frame designated in the timer's mapping
  (`alarmDeviceId`, `TimerAlarms.kt`, `TimerControls.tsx`). No frame was designated
  (`alarmDeviceId` null), so Frame armed nothing.
- SPEC-031 says that with no designated frame the foreground Ramka card's opt-in sound plays. But
  Ramka's card yields its sound to any managed host (`__domosensoFrameTimerHost.managed`,
  `TimerBrowser._manageHost`), and Frame always declares itself managed. Each side left the sound
  to the other.
- Not the cause: the tablet's speaker and alarm stream (alarm volume 11 of 15, not muted), exact-
  alarm permission (allowed). The assistant's spoken replies on the same tablet are heard.

## Goal

A home that lists a timer in Ramka's `timers` input gets:

1. one timer tile in the controls page's Home group, the same size and look as the appliance tiles
   there, set with arrow buttons, no digits typed;
2. one indicator on every other page while a timer runs;
3. at the end, a full-screen alarm on every Ramka page with sound, on every client that shows Ramka,
   until someone dismisses it.

## Behaviour

### The tile (`timer-tile-card`, new)

One tile per timer, placed in the Home group (`ui.controls.home`) after the appliance cards. The
separate timers group (`ui.timers.heading`, core `tile` + more-info) is removed. Grid options match
`status-card` in that group.

| state | shows | controls |
|---|---|---|
| idle | icon, label, `Gotowy`; the duration large | ▼ shorter, ▲ longer, Start |
| active | remaining time large (`m:ss`, `h:mm:ss` from one hour), "of <duration>", end time, progress bar | +1 min, Pause, Cancel |
| paused | remaining time in the paused colour, `Wstrzymany` | Resume, Cancel |
| finished, not acknowledged | tile pulses (two alternating backgrounds, 500 ms), `Czas minął`, duration and end time | Dismiss (primary), +1 min |

- Arrow steps: 1 min up to 10 min, 5 min up to 60 min, 15 min up to 3 h; minimum 1 min, maximum 3 h.
  Holding an arrow repeats every 300 ms after 500 ms.
- The idle duration is the last duration started from this tile on this client (browser storage,
  per timer entity), else 5 min. Verified on 2026.9.2: core resets the `duration` attribute to the
  configured value on finish and on cancel, so Home Assistant cannot hold it.
- Actions call core services; the Frame bridge observes them (SPEC-031): `timer.start` with
  `duration` (Start), `timer.pause`, `timer.start` (Resume), `timer.cancel`. +1 min on an active
  timer is `timer.start` with `duration` = remaining + 60 s, because `timer.change` (verified on
  2026.9.2) refuses to go beyond the run's starting duration. A paused timer offers no +1 min.
  +1 min on a finished timer acknowledges it and starts a 1 min run.
- Touch targets at least 52 px; no text input anywhere in the flow.

### The indicator (`timer-status-card`, changed)

- A single pill, bottom-left: timer icon and remaining time; paused colour when paused. With
  several running timers, the one ending first, plus `+N`.
- Tap runs the dashboard's show-controls script (`script.<prefix>_show_controls`), not more-info.
- Hidden while the controls page is shown (`input_select.<prefix>_mode` is `controls`); the tile is
  visible there.
- Badge handoff, compatible both ways: a Frame that can hand its badge over adds
  `badgeHandoff: true` to the host object (`{version: 1, managed: true, badgeHandoff: true}`). The
  Ramka then draws the pill and dispatches `domosenso-frame-timer-pill` (`{version: 1, drawn: true}`)
  once per host; Frame forwards it and stops drawing its native `TimerBadge` for that document.
  An older Frame (no `badgeHandoff`): the Ramka hides its pill, Frame's badge stays. An older Ramka
  (never dispatches): Frame keeps its badge.

### The alarm

- When a run completes and is not acknowledged, `timer-status-card` shows a full-screen overlay on
  every Ramka page, ambient screens included: pulsing card, `Czas minął`, label and duration, end
  time, Dismiss (primary, at least 72 px high) and +1 min.
- **Who sounds it (amends SPEC-031):**
  - a designated frame (`alarmDeviceId`) keeps its native Android alarm, foreground and background;
  - with no designated frame, every Frame client in the foreground showing that Ramka dashboard
    plays the native foreground alarm (`STREAM_ALARM`), and wakes the screen through its screen
    hold;
  - a plain browser plays the card's Web Audio sound when the page is visible and sound was
    unlocked once (browsers need one tap; the existing `sound_enable` opt-in stays for that);
  - on one tablet the native sound and the card's sound never play together (SPEC-031 receipt
    handshake, unchanged).
- **Sound bound (amends SPEC-031's 30 s):** the alarm repeats until Dismiss or +1 min, at most
  5 minutes; after that it stops sounding and the overlay stays until dismissed.
- Dismiss on any client records the acknowledgement (SPEC-031 receipt) and stops the sound and the
  overlay on all clients.
- Voice capture is suspended while sounding (SPEC-031, unchanged).

## Devices, integrations

No new devices or integrations. Home Assistant `timer` helpers (core), Frame and the Frame HA
integration as in SPEC-031.

## Inputs

No new inputs. `timers` (list of `{entity, label}`) is unchanged and now drives the tile, the
indicator and the alarm.

## Provides, consumes

Unchanged entities and events. Card types: `custom:timer-tile-card` (new, `stable`),
`custom:timer-status-card` (optional `mode_entity`, `mode_state`, `show` added; behaviour changed as
above). Host handshake `__domosensoFrameTimerHost` gains `badgeHandoff` and the event
`domosenso-frame-timer-pill` (`additive-only`; `version: 1` keeps its meaning).

## Artifacts and ownership

| artifact | layer | change |
|---|---|---|
| `components/ramka/cards/timer-tile-card.js` (+ test) | managed | new |
| `components/ramka/cards/timer-status-card.js`, `timer-browser.js`, `timer-browser-sound.js` (+ tests) | managed | pill, overlay, badge handoff, 5 min bound |
| `components/ramka/templates/_controls-tiles.jinja`, `dashboard.lang.yaml.j2` | managed | tile in the Home group; timers group removed |
| `components/ramka/translations/{en,de,pl}.json` | managed | `card.timers.*` keys for the new states and buttons |
| `components/ramka/component.yaml`, `UPGRADE.md` | catalog | 0.38.0, card listed |
| domosenso-frame: `src/ha/webview.ts`, `App.tsx`, `TimerAlarms.kt`, `TimerAlarmPolicy.java` | Frame app | badge handoff, foreground alarm with no designated frame, 5 min bound |

## Compatibility

- Ramka 0.38.0, minor: a dashboard card is added, the timers group is removed, behaviour of a
  `stable` card changes. `UPGRADE.md`: re-render; a home that linked to the timers group by its
  heading finds the timer in the Home group.
- An older Frame (no `badgeHandoff`) with Ramka 0.38.0: one indicator (Frame's), no Ramka pill;
  the alarm behaves as today until Frame is updated.
- A newer Frame with an older Ramka: no pill event arrives, so Frame keeps drawing its badge.

## Tests

- node: `timer-tile-card` states, arrow steps and bounds, hold-to-repeat, the services called per
  button; `timer-status-card` pill hidden on the controls page, overlay on completion, badge handoff
  with and without `badgeHandoff`; sound stops at 5 min and on acknowledgement; translations in en/de/pl; no literals.
- `catalog_check --strict`, `pytest`, `ha-check ramka` with the demo home's timer.
- Staging: start, pause, +1 min, cancel and completion against a real `timer` helper on 2026.9.2.
- Both installations (feature parity): the server's Ramka in a browser and the standalone tablet's
  Frame Pilot; a 1 min run must be heard and shown on each with no designated frame, then dismissed
  from the other client.

## Out of scope

- Voice timers (the reported impracticality of setting a timer by voice) — a separate issue.
- Several alarm sounds or a chosen ringtone; volume control from Ramka.
- Creating or deleting timer helpers from the tile.

## Open questions

1. With no designated frame, every foreground Frame client rings. In a home with several frames
   that may be loud; the alternative is "the frame where the run was started", which needs the
   start's origin recorded per run (a frame-ha change). Proposed: every foreground client, because
   it needs no new state. Maintainer's call.
2. The 5 min sound bound is a product choice, not verified against Android's limits for foreground
   `STREAM_ALARM` playback (inference: no limit while the app is in the foreground).
3. Placement in the Home group follows the maintainer's request; a home with no appliances still
   gets the Home group heading for the tile.
