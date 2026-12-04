# SPEC-063 Ramka dishwasher status and unload history

Status: approved for isolated staging, 2026-12-04. The owner accepted the status-tile
prototype and explicitly authorized both worktrees and a separate staging deployment.

Ramka adds an optional dishwasher tile to the existing Status screen. Tapping it while a
finished wash still needs an assignee opens the full-screen view at the person buttons and
a short cycle summary. A successful claim opens the full cycle detail view. Older unclaimed
cycles stay in history. If exactly one older cycle needs a claim, the tile can open it directly.
Statistics show a monthly race with a three-place podium. One recorded claim counts as
one unload for each person credited on that cycle, in the calendar month of the
assignment timestamp in the Home Assistant server time zone. Ties share a rank.
Each person can still see the date of their last recorded claim.
A successful assignment briefly celebrates with confetti unless reduced motion is enabled.
Cycle details thank the person who unloaded and give their name the strongest visual emphasis.
History combines a browsable monthly calendar and a selected day's cycles. A recorded
assignment appears on its local recording day, and an unassigned cycle appears on its finish
day. On each day, initials mark the people with the most recorded unloads, including ties.
Actionable older cycles remain visible across months. The monthly podium keeps the same
recording date rule as the calendar.

## HA contract

Dishwasher Duty owns the history, eligible people and changes to claims. The tile uses one
Duty device and config entry. It looks up the eligible entity IDs via that device's credit sensors
and displays their Home Assistant person names. Household data stays in the private installation.
A dashboard never maintains a second list of names or stores claims in the browser.
Current claims use the ordinary Duty action; closed claims require the explicit cycle ID with
`claim_past_cycle`. The staging revision of that action is pinned to upstream PR #10.
A released Duty version without it still supports the ordinary current claim.

`status.dishwasher` defaults to absent. When enabled it names the appliance state sensor
(`entity`), Duty binary sensor (`claimable`) and Duty counter (`cycles`). Optional
`program`, `phase`, `duration`, `water` and `energy` references are ordinary Home
Assistant entities. `highlight_person` optionally marks one eligible HA person with a
heart in the chooser, cycle details and race. It has no effect on points or eligibility.
`running_state` defaults to `in_use`. Recorder samples are scoped to the
selected run. A missing measurement is omitted. The existing Status hold timer is also
available for the dishwasher view. No physical-appliance command is sent.

The catalog owns the generated Ramka dashboard and modules. Runtime fixtures are private
and staging-only. The appliance and people can be tested on fresh Home Assistant using the
real Duty integration and synthetic state changes. This staging acceptance excludes production
rollout, tablet changes and a release. Test the card, catalog render, normal-user HA service
calls, live and historical assignment, and the visible result on a tablet-size browser.
