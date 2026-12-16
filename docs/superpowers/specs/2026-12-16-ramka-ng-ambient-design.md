# Ramka NG Ambient for everyday use

Design proposal, 2026-12-16. M1.1-C. See [SPEC-091](../../../.ai/specs/SPEC-091-2026-12-16-ramka-ng-ambient.md) for the proposed HA contract. Examples are fictional. The reference is main at 06eae546 plus the timer behaviour under review in #528. Reconcile with the landed shell before building.

## Intent and decisions

Someone crossing the room should see what needs attention, then reach the right detail with one tap. Keep a predictable loop, space for photographs and a way back to Classic.

The owner chose a regular Status stop plus contextual Home shortcuts (A). A Status stop alone (B) leaves a long wait. Reordering on an event (C) disrupts the sequence and competes with the notices hub. The owner also chose to add a second photo mode now, with one random album for a whole pass and two or three photos between groups. Keep the separate show. The precise timing, controls, selection policy and exceptions below are proposals.

## A pass on a wall screen

    Home → Climate → Air → photos 1,2 → Status → Plants → photos 3,4,5 → Plan ↺
            information        20 s       information         30 s

With six 20 s information screens, two plant pages of 10 s within the Plants slot and five photos of 10 s, that is 170 s. In separate mode, one normal Photos step replaces both breaks at its configured position, for 140 s. Both examples assume uninterrupted automatic rotation. No automatic approach or wake changes.

Home keeps the photo, climate, air and optional next event. A compact row reserves up to two targets in configured order, one per kind. Show a dishwasher awaiting a claim and a running, paused or failed print. If there are several of one kind, prefer a failure then configuration order. Hide each shortcut when its condition clears. Keep the clock, timer, alert and event readable. Reclaim empty space. No interrupt, implicit dismissal or device action. The calendar preview can open the full Calendar without rotating through it.

Status uses an across-room layout. Put dishwasher and printer first, then grouped power, openings and lighting summaries. Preserve configured order within a group. When space is tight collapse secondary summaries into a labelled link to full Status. Keep all configured items reachable there. Use existing Status formatting and distinguish unknown, offline, idle, working, failed and finished. No synthetic zero or previous reading after access loss.

Reuse tilesOf, dishOf, faceOf, printer data and detail actions from pages/status.js. Extract shared selection and opening logic from the Dashboard-only mountMachine. Respect screen visibility, component flags, grants and current state on render and again at activation. Route a tap through ramka-app.js to Dashboard Status and open the correct device after navigation. Resolve by entity and kind against fresh tiles, never by a stale array position. A ready dishwasher opens the existing claim dialog. A tap alone cannot record a claim. Cancel a pending open on another navigation or invalidation. Missing, hidden or forbidden targets never resolve to another device. A swipe cannot activate a target.

## Scheduling

Keep one per-mounted-screen scheduler in pages/ambient.js. Distinguish a rotation stop from the page type so two photo breaks can share a renderer. Settings retains one photos id. Preserve the persisted order of enabled items on edits. For a fresh opt-in use overview, climate, air, status, plants, photos, plan as the example order. Existing choices and rotate-off remain intact. Status and Calendar controls only appear with their sources. Keep a screen with no usable room sensors on its existing empty layout.

A regular stop gets 20 s. Give Plants at least max(20 s, page count × configured page seconds). Use six plants per page and a 10 s fallback. When rotating, let the scheduler advance groups without wrapping early. Hold the last group for any remainder. A manual change gets a full page duration. With rotation disabled preserve existing manual browsing and internal plant paging. Ordinary HA updates cannot restart the loop.

Freeze the position and remaining visible time on music takeover, a timer modal, a sheet or a hidden document. Release any elapsed callbacks and resume without skipping. Preserve the existing swipe out of music and music-in-rotation option. Dashboard pauses the pass while the app remains mounted. Return to the same stop if valid. A reload, power-off or change of screen identity starts a fresh pass. A new list rebuilds once, clears stale selection and rechecks eligibility. Manual vertical navigation moves a stop and resets its dwell. Horizontal navigation moves a view within the stop. Returning to an earlier stop by hand reuses the plan. Advancing past the last stop starts a new pass. Never replay missed stops at wake.

## Two photo modes

**Separate** remains the default. Keep the current HA series, album picker, automated tick, captions, Photos dashboard, next event, stay and Classic behaviour. With rotation off or photos excluded, do not generate interleaved stops. Manual Photos remains available when configured and allowed.

**Interleaved** replaces the one automatic Photos stop with two breaks. The render list excludes photos when finding boundaries. Place the first break after Air and the second after Plants when these are distinct, ordered and leave information on both sides of each break. Otherwise use the interior boundaries nearest one third and two thirds of the ordered list, removing duplicates and keeping at least one information stop between breaks. With two information stops use one break. With fewer than two use the existing separate behaviour. Omit unavailable stops and never create adjacent photo breaks. The pager counts stops and shows progress within the current break separately.

Use five distinct full-screen pictures when possible. Split five into 2 + 3, four into 2 + 2, three or two into one break of that size, and one into a single short break. With one boundary cap the draw at three. No pictures means no breaks. Never top up from another album. Use the existing photo seconds per visible picture. Home previews the first picture of the same batch without consuming it. When there is no eligible image leave the photo area out. A tap opens a local enlarged view of that same picture with a route to the normal Photos page. A horizontal swipe in a break browses within that break and restarts the photo dwell. A vertical swipe skips the rest of that stop.

## Ownership and failure handling

HA owns album settings, indexed files, photo timing preference and the shared slideshow. The existing picker draws from one event folder, weighted by unseen files. Its clock advances even on other pages. Driving that cursor per client would skip pictures and mix albums during a pass. Freezing it would interfere with other clients. Use a transient, screen-local selection over the existing HA photo index for this mode only. Reuse index loading, photo fill and caption formatting. No writes to the shared series, picker history, files or another screen. The existing slideshow can advance independently. Separate mode's sequence and interleaved displays have no cross-mode uniqueness guarantee.

At the first information stop snapshot the permitted album selection and index. Use the first available cached validated index or accept its first successful load before the first break. If still missing there, skip the photo breaks for this pass. Do not block the information loop. Require existing readable photo and album sources and a valid configured local index. Explicit chosen folders include descendants by path segments. Use the most specific matching selected folder for each file so nested selections do not double count. With all albums, or a known empty selection under existing semantics, group by the first path segment. Read folder membership from the original folder and display from the indexed path, including long-path stand-ins. Ignore duplicate paths. Never widen a missing explicit selection to the entire library.

Draw one nonempty eligible album with equal probability, excluding the previous album when another is available. Shuffle its items without replacement for the pass. No new persistent history. Only load the current and next image. Use the existing same-origin local photo root, encode path segments and reject traversal, absolute and external paths. Never log filenames. A failed image can be replaced once from unused entries of the same album, otherwise skip it. A selection or permission change immediately clears invalid images and pending loads, with a fresh choice next pass. Ignore stale load completions after a pass change. No background work after teardown.

## Delivery and acceptance

1. Define helper defaults, capabilities, rendering, translations and settings. Prove unchanged upgrades and opt-in ordering before touching the scheduler.
2. Implement deterministic timing, photo selection and playback. Cover two simultaneous clients, one manual and one rotating, with different lists. Verify no new HA photo step calls, no duplicate intervals and correct behaviour through loss of sources.
3. Share device presentation, add Ambient Status, Home quick actions and Calendar preview, and verify route identity after delayed HA updates. Keep timer and native panel access intact.
4. Test with a fresh fictional profile and two isolated installation profiles. Verify two full loops per mode with an injected clock, a real-time pass, light and dark landscape, short WebView and portrait. Include interrupted last plant group, absent photos, nested albums, short batches, failed images, gestures, running music, timer alarm, lost permissions and fallback to Classic. Verify all configured Status items remain reachable. Use the real paired app for wake, sound and reconnection after release.

Leave exact CSS, module boundaries and deterministic random test seams to the builder. A component release, home configuration, physical writes, notices centre work, native app changes, and new air metrics are outside this design change.
