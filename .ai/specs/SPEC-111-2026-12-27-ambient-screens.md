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

## Amendment 2 (2026-12-29): the overview has its own list of cards

The rotation list decided two things: which screens turn, and which cards the overview shows. A home that did not want the Climate screen in the turn
lost the temperature on the overview too. The two are separate wishes: the overview is the home at a glance, the rotation is what follows it.

- Settings has a card **Overview** after *Turn through screens*, with one chip per part of the overview: photo, temperature, weather, air, music, calendar, machines that need
  attention (the shortcuts to a printer or a dishwasher). Every part is listed (the owner, after the first trial); what this screen's layout cannot show or the home has not is
  greyed out, with a line that says so. Near the sofa the weather is the outside line of the temperature card: its chip turns that line off, and is greyed out without the card.
- Every part is shown until it is switched off here. The rotation list no longer changes the overview; `status` in a stored list means nothing any more.
- **Music** is new on the overview: a low card in the bottom row with the cover, the title and the artist, while the player plays and up to ten minutes into a pause. Otherwise
  its neighbours take the room. With *Music in Ambient* on takeover the music screen still covers the overview; the card is seen after it is swiped away.
- The choice is the screen's own: `input_text.<prefix>_ng_<s>_overview_hidden`, the parts left out, comma-separated, as `hidden` does for Controls. A screen with `local: true` keeps it in
  its browser. A home that has not rendered the helper yet shows every part.
- `input_select.<prefix>_ng_<s>_event_preview` leaves Settings. The helper stays (a stable id): while the new list was never written, `hide` still leaves the calendar out.
- An overview with nothing to show is passed over, as before; when it is the only screen it shows every part. That covers a list with only the music while nothing plays.
- An overview that is not in the list of screens is not shown, turning or not: Ambient starts with the list's first screen. Until now it was shown first and left for good after 20 s, which
  only worked because the list could empty it.
- The photo keeps one tie to the rotation: with the interleaved photo mode the overview shows a photo of the pass's album, and none while that is not loaded.

**Approaches.** (a) A list of the parts left out, chosen by the owner: one card, one helper, and a part added later shows by itself. (b) A switch *as in the rotation / own*: keeps the tie
the owner wants gone. (c) Show or hide per part, as *Photo captions* has: seven helpers and a long card.

**Not in it:** the order or size of the cards, new cards for energy or the appliances.
