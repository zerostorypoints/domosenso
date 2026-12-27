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
