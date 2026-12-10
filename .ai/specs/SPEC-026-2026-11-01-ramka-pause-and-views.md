# SPEC-026: Pause the rotation and swipe through a page's views (ramka, unreleased)

- Status: approved 2026-11-01 by the maintainer (the behaviour, in a brainstorm; the mechanism
  below is the builder's and marked **Decision**)
- Source: the maintainer, at the tablet: a tap anywhere opens the controls, so there is no way to
  stop on a page and read it before the rotation moves on.

## Goal

1. **Pause.** A hidden target in the bottom-right corner of the rotation. A tap freezes the page on
   screen and the view inside it (the plant page, the photo); a small play button then shows in that
   corner, and a tap on it resumes, the page on screen getting its full time again.
2. **Sideways swipes** step through the views of the page on screen: plants, the previous or next
   plant page; photos, the previous or next photo of the series (round the series). A page with one
   view (climate, air, status) ignores them. A swipe restarts the page's time; while paused it changes
   the view and the rotation stays paused.
3. Nothing else changes meaning: up and down still turn pages (and keep a pause), a tap anywhere but
   the corners still opens the controls, and coming back from the controls finds the frame as it was
   left, paused on the same view.
4. **A pause ends by itself when the screen goes off** (mode `off`, the radar's off delay), so the
   next person who comes gets the rotation. Swipe up on the controls (the rotation from its first
   page) ends it too.

Non-goals: pausing the music view (it has no rotation); sideways swipes on the controls, the calendar
or the music view; an animation between views.

## Contract

New entities (`provides`, stable):

- `input_boolean.<prefix>_paused`: on while the rotation is paused. Restored over a restart.
- `script.<prefix>_{pause,resume}`: pause only while the rotation shows (mode `ambient`, music view
  off); resume always.
- `script.<prefix>_{view_next,view_prev}`: one step through the views of the page on screen, through
  `script.<prefix>_view_step` (field `step`, 1 or -1).
- `input_number.<prefix>_plants_page` (with plants): the plant page on screen, 0-based; the card shows
  it modulo its page count.
- `sensor.<prefix>_photo_series` (with photo_dir): attributes `photos` (the series, paths as
  `input_text.<prefix>_photo` holds them) and `index` (the photo on screen; `index` equal to the
  count: the series is over); state the index. Set by event `<prefix>_photo_series`; excluded from
  the recorder. `script.<prefix>_photo_series_new` picks a new series.
- Automation `<prefix>_pause_end`.

Cards:

- `corner-taps-card`: a swipe rule takes `left` and `right` scripts (finger moved left / right: a
  drag of 80 px or more, under 1.5 s, more horizontal than vertical, the same thresholds as up and
  down); new option `pause: {entity, conditions, pause, resume, size}` draws the bottom-right target
  while the conditions hold, with a play button while the entity is on; a tap on it runs `resume`
  when the entity is on, else `pause`, and never counts as a tap anywhere.
- `plants-card`: new option `page: <entity>`; with it the card shows that page and turns none
  itself (no timer, no page kept in the browser). Without it, as before.

## Decisions

- **Decision: the state lives in Home Assistant, not the browser.** The rotation is a Home Assistant
  script, restarted by a watchdog and by every return to ambient; only a helper they all read can
  hold it. `ambient_start` and the watchdog do not run the loop while paused; `ambient_stop` (leaving
  ambient, the music view coming on) does not reset the page to the first while paused; the loop's
  while-condition includes the pause; pausing stops the loop (`ambient_stop` triggers on it) and
  resuming starts it (`ambient_start` triggers on it).
- **Decision: plant pages turn in Home Assistant** (`input_number.<prefix>_plants_page`), not in the
  card: a swipe and a pause must reach them, and the loop already counts the pages. The plants
  stage shows the page on screen for `plants_page_s`, turns, shows the next, at most two per pass as
  before, and turns once more after leaving so the next pass continues.
- **Decision: the photo series is kept** (`sensor.<prefix>_photo_series`), so a swipe can step back
  and a resume continues the same series. The photos stage continues a series that is not over and
  picks a new one when it is (or is empty). A series left by a vertical swipe is continued on the
  next visit.
- **Decision: next after the last photo is the first of the same series** (round, both ways), the
  same as plant pages.
- **Decision:** the pause target is the same size as the top corners (`size`, 72 px); the play
  button is a 40 px dimmed circle inside it, so it does not spoil a photo.
- **Decision:** a vertical swipe onto the photos page while paused shows a photo of the current
  series, or a new series when it is over (the loop that would pick it is stopped).

## Amendment (2026-11-01, SPEC-028)

The non-goal "sideways swipes on the controls" is narrowed: with the optional input
`floorplan: true`, a sideways swipe on the controls switches between the controls and the floor
plan (SPEC-028). Sideways swipes on the calendar and the music view stay a non-goal, and without
the input the controls ignore them as before.

## Amendment (2026-12-05): the screen contract

A remote (the knob, SPEC to follow in its own component) must read what the Ramka shows and tell it
what to show, without knowing its entities. The Ramka offers one sensor and one script.

- `sensor.<prefix>_screen`: the state is the screen on the wall: an ambient page (`climate`, `air`,
  `plants`, `photos`, `status`), `music` while the now-playing card shows, else the tablet's mode
  (`off`, `controls`, `calendar`). Attributes: `component: ramka`, `screen_contract: 1`, `label`
  (the Ramka's name), `area` (the area of the radar's presence entity, null without one), `screens`
  (`[{id, label, icon}]`: the live pages in rotation order, then `music` while a player plays and
  its page switch is on), `paused` (false while the music shows in takeover: the hidden page's
  pause is kept, but nothing on the wall is paused), `pausable` (true while the mode is ambient and the screen can be paused: every
  page, and the music in the music mode rotation; false for the music in takeover and for off, controls,
  calendar), `views` (true where a sideways step means something: several
  plant pages, photos, several air rooms; false while the music view shows).
- `script.<prefix>_screen_show(screen)`: only in `ambient`; an id not in `screens` does nothing. A
  page is chosen and the rotation paused on it, and the music goes (takeover: `ambient_music` off;
  rotation: the music's turn stopped, `music_turn` off) after the page is set, so the loop does not
  start on the music's end. `photos` shows the series' photo, a new series when it is over, as a
  paused swipe onto the photos does. `music` shows the card: takeover `ambient_music` on and not paused;
  rotation the turn stopped, `music_turn` on, paused.
- **Decision:** `screen_contract` is a plain integer; a remote refuses a higher one it does not know.
- **Decision:** the labels are the English page names, as the rest of the package (rendered once,
  lang `en`); a remote shows its own text for the ids it knows and the labels for the rest.
- `pause` and `resume` take part (SPEC-054 amendment 1): the pause also works on the music's turn.
- No new setting: the contract has no value a person changes, so the Ramka settings dashboard is
  unchanged.

## Amendment (2026-12-05, owner): a pause holds the page, not its views

Until now a pause held the page and its view. A pause (the corner's, or the knob's `screen_show`) now
holds the page only: while paused in ambient with the music view off, the photos page shows the
series' next photo every `photo_s` (a new series when it is over, as the loop does), the plants page
turns its plant pages every `plants_page_s`, the air page (several rooms) its rooms every
`air_page_s`, not while the air trend chart holds the room. Climate, status and music have one view.

- **Decision:** `script.<prefix>_paused_views` (mode restart) waits the page's time, then calls
  `view_step` (step 1, `ticker: true`), so the ticker and a sideways swipe share one step. Automation
  `<prefix>_paused_views` starts it on a pause, a new page or the start of Home Assistant while the
  mode is ambient, paused and the music view off, and stops it otherwise (resume, the screen leaving
  ambient, the music). A sideways swipe while paused steps at once and restarts the wait.
- Resume and the screen off behave as before. Takes the place of "while paused the view stays".

## Amendment (2026-12-07, owner): a pause holds the page and its view

Takes the place of the amendment of 2026-12-05. With the views turning, a pause on the plants page
left the owner on the page but not on the plant he wanted to read. A pause now holds the page and
the view on screen until resume, the screen off or a swipe up on the controls.

- Sideways swipes while paused still step to the next or previous view and keep the pause; the view
  then stays.
- What breaks: `script.<prefix>_paused_views` (STABLE) no longer turns the views. **Bridge:** for
  0.37.0 the script stays under its id and does nothing; 0.38.0 removes it. Automation
  `<prefix>_paused_views` goes now (nothing outside the component starts it). `view_step`'s field
  `ticker` is accepted and ignored until 0.38.0.
- Affected: homes with a plants page, a photos page or several air rooms, which see the pause stop
  turning their views after the update. No input changes.
