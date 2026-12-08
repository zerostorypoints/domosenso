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
| paused | remaining time in the paused colour, `Wstrzymany` | +1 min, Resume, Cancel |
| finished, not acknowledged | tile pulses (two alternating backgrounds, 500 ms), `Czas minął`, duration and end time | Dismiss (primary), +1 min |

- Arrow steps: 1 min up to 10 min, 5 min up to 60 min, 15 min up to 3 h; minimum 1 min, maximum 3 h.
  Holding an arrow repeats every 300 ms after 500 ms.
- The idle duration is the last duration started on this timer. Source: proposed, the timer
  entity's `duration` attribute after a run (inference: core keeps the last `timer.start` duration
  there until restart; verify on 2026.9.2). Fallback when it is the configured default: 5 min.
- Actions go through the existing SPEC-031 command path when Frame's host offers it, otherwise core
  services: `timer.start` (with `duration`), `timer.pause`, `timer.start` (resume), `timer.cancel`,
  `timer.change` (+60 s, active and paused; verify for paused on 2026.9.2). +1 min on a finished
  timer starts a 1 min run and acknowledges the finished one.
- Touch targets at least 52 px; no text input anywhere in the flow.

### The indicator (`timer-status-card`, changed)

- A single pill, bottom-left: timer icon and remaining time; paused colour when paused. With
  several running timers, the one ending first, plus `+N`.
- Tap opens the controls page at the Home group (the dashboard's own navigation), not more-info.
- Hidden while the controls page is shown (the tile is visible there).
- Host handshake: Frame announces `version: 2, ownsBadge: false` and stops drawing its native
  `TimerBadge`. With a `version: 1` host (an older Frame), Ramka hides its pill, so there is still one
  indicator (Frame's), and Frame's badge keeps its current behaviour.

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
`custom:timer-status-card` (config unchanged, behaviour changed as above). Host handshake
`__domosensoFrameTimerHost` gains `version: 2` and `ownsBadge` (`additive-only`; `version: 1`
keeps its meaning).

## Artifacts and ownership

| artifact | layer | change |
|---|---|---|
| `components/ramka/cards/timer-tile-card.js` (+ test) | managed | new |
| `components/ramka/cards/timer-status-card.js`, `timer-browser.js`, `timer-browser-sound.js` (+ tests) | managed | pill, overlay, v2 handshake, 5 min bound |
| `components/ramka/templates/_controls-tiles.jinja`, `dashboard.lang.yaml.j2` | managed | tile in the Home group; timers group removed |
| `components/ramka/translations/{en,de,pl}.json` | managed | `card.timers.*` keys for the new states and buttons |
| `components/ramka/component.yaml`, `UPGRADE.md` | catalog | 0.38.0, card listed |
| domosenso-frame: `TimerControls.tsx`, `useTimers.ts`, `TimerAlarms.kt`, `TimerAlarmPolicy.java` | Frame app | no badge with a v2 dashboard, foreground alarm with no designated frame, 5 min bound |

## Compatibility

- Ramka 0.38.0, minor: a dashboard card is added, the timers group is removed, behaviour of a
  `stable` card changes. `UPGRADE.md`: re-render; a home that linked to the timers group by its
  heading finds the timer in the Home group.
- An older Frame (`version: 1` host) with Ramka 0.38.0: one indicator (Frame's), no Ramka pill; the
  alarm behaves as today until Frame is updated. Kept for one minor version.
- A newer Frame with an older Ramka: Frame sees no v2 dashboard and keeps drawing its badge.

## Tests

- node: `timer-tile-card` states, arrow steps and bounds, hold-to-repeat, the services called per
  button; `timer-status-card` pill hidden on the controls page, overlay on completion, v1/v2 host
  handling; sound stops at 5 min and on acknowledgement; translations in en/de/pl; no literals.
- `catalog_check --strict`, `pytest`, `ha-check ramka` with the demo home's timer.
- Staging: start, pause, +1 min, cancel and completion against a real `timer` helper on 2026.9.2;
  verify the `duration` attribute and `timer.change` on a paused timer.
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
