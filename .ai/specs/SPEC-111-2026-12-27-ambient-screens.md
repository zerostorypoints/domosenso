# SPEC-111 Ambient: every room's appliances, three energy screens, the music per screen

Status: approved 2026-12-27 by the owner (design in the session; this file records it).
Base: ramka 0.63.0; planned as ramka 0.64.0. Changes SPEC-101 (Ambient), SPEC-091 (Status in Ambient) and extends SPEC-054, SPEC-100, SPEC-102, SPEC-107.

## Intent

Somebody sets a screen's Ambient on that screen, without being an administrator, and each screen of it shows the whole home.

What must not happen: one screen's choice of music changes another's; a home that updates finds its music behaving differently;
a list that still names `status` shows a black screen; a swipe or a tap in Ambient switches a machine.

## Approaches

| approach | trade-off |
|---|---|
| **The appliances as Climate: one stop with every room, left and right through the rooms (chosen)** | the rotation gets shorter; a room is one swipe away |
| A stop per room, now also for speakers | nothing new to learn; a home of six rooms turns for two minutes |
| **Energy as three ids of the list (chosen)** | three more buttons at most |
| One Energy screen with views | the rotation would never show the wiring or the forecast |
| **The music's mode as a helper per screen (chosen)** | one more helper |
| The home's helper in Ramka's Settings | a TV's user would change the wall tablet |

## What it does

1. **Music.** `input_select.<p>_ng_<s>_music_mode`: `home` (first value: as `input_select.<p>_music_mode` and
   `input_boolean.<p>_page_music` say), `takeover`, `rotation`, `off`. Settings shows three: takes over, in the rotation, not shown; under
   `home` the one in force is pressed. On a `local` screen the choice is the device's. The classic Ramka keeps the home's helpers.
2. **Appliances.** `appliances` in the list is one screen: every room with every device. Left and right go through the rooms and back
   to all. A home of one room has that room. The title is the room's. `appliances:<space>` stays the step of a space that is active: it opens
   on that room. Speakers, air conditioners and TVs are shown and still never come by themselves. Turning, a space does not join beside `appliances`.
3. **Energy.** `energy` as before, `energy_installation` and `energy_forecast`: the page's cards, offered where the page has them. A tap opens that
   view of the page; the card itself takes no touch.
4. **Status** leaves Ambient and the choice; a stored `status` is no screen and stays in the list,
   because the overview's shortcuts to a printer or a dishwasher ask for it (SPEC-091). The Dashboard's page and the classic Ramka stay.

## Plan

1. Music: store, `musicMode`, Settings, package, settings dashboard, translations; tests in `ambient-music`, `settings`, `test_ramka_ng.py`.
2. Status out: `ambient-status.js`, store, Settings; tests.
3. Energy: two pages in `energy.js`, Settings; tests.
4. Appliances: `mountHome` read from afar and without buttons, views in `ambient-appliances.js`, the steps and the title in `ambient.js`; tests.
5. README, UPGRADE, contract, version, golden files, browser screenshots at 1280x800 and 1920x1080.

## Review focus

- A stored list of `status` alone: the overview with all its cards.
- A room that disappears while it is on screen (Home Assistant reloads its templates): back to all rooms, no error.
- A helper that does not exist yet (new cards, package not reloaded): the home's mode, no choice in Settings.
- Takeover of a washer while another room is swiped to: the next takeover opens on its own room again.
- The diagram's words on a TV: read from the screenshot, not assumed.

## Amendment 1 (2026-12-29): a pause for Ambient's screens

Somebody who looks at a screen longer than its 20 s had only the switch in Settings, which stays off until it is switched on again.

- While the screens turn and there is more than one, the header has a pause button, left of Controls. Paused, it shows a play icon and the word on a neutral chip (upright and
  on a phone the icon alone; an upright phone leaves the header's weather out for it).
- It keeps the **screen**, without a time limit. What a screen turns by itself goes on: the photos of the show, and in interleaved mode those of the break on screen, round and round.
- Neither the music nor an appliance takes a paused screen; one that had the screen at the pause keeps it while it asks for it. When it ends or is swiped away, it does not come back before the pause ends. What was sent away before stays away after the pause. The rain radar stays when the rain ends.
- A swipe changes the screen, and the new one stays. A visit to the Dashboard keeps the pause.
- It is the browser's own and is written nowhere, so one screen's pause leaves the others alone. It ends with the button, a reload or leaving the view, when the tablet's screen goes off or the turning is switched off.
- Accepted: a change of the rotation list or the photo mode starts from the overview, still paused; a break whose photos are gone (the source is away, another album was
  chosen) gives way to the next screen; the turning's helper unavailable for a moment ends the pause.

Not chosen: a long press (nobody finds it), a helper of Home Assistant (it would stop every browser that shares the screen), an end after some minutes (the owner wants none).
