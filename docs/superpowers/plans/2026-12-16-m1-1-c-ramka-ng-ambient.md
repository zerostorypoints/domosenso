# M1.1-C · Ramka NG Ambient Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show a predictable Ambient loop with all plant groups, an optional album across two breaks, a Status stop, two contextual Home shortcuts and an independent event preview.

**Architecture:** HA owns preferences, the photo index, shared series, grants and device state. Each mounted NG card owns one transient pass, one active deadline and at most one pending detail request. Keep the pass in the app across page unmounts and render it through Ambient's existing pages, widgets and pager.

**Tech Stack:** HA Container 2026.12.2, Jinja, YAML, ES modules, Node 22+, happy-dom, pytest via uv, Chrome.

**Spec:** [Approved SPEC-091](../../../.ai/specs/SPEC-091-2026-12-16-ramka-ng-ambient.md) and [approved design](../specs/2026-12-16-ramka-ng-ambient-design.md), 2026-12-16. Read both before starting.

## Global Constraints

- One reviewable change to Ramka. Base implementation on main containing #528 (4db15dab, Ramka 0.46.0). The design branch predates that merge. Integrate current main before editing runtime code and check the landed timer and Settings paths.
- Keep the seed `overview,climate,air,photos`, rotation off by default, one persisted photos token when selected, max 255 characters. Preserve existing helpers, approach, sleep, Classic and manual Photos.
- Only two optional screen settings. No new installation inputs, endpoints, services, events, persistent photo history, grants, notice rules, native code or dependencies. A missing or denied source never broadens access.
- English, German and Polish. Use existing tokens and translated, accessible buttons. Only fictional fixtures in this repository. No household evidence, image names or credentials in logs or PRs.
- Tasks are pending. Use one branch and one final PR after authorization. Release, installed settings and physical testing are separate operations.

## Review Focus

- A screen with its seed already set loads while the new helpers are still absent (1).
- A sheet closes under a timer alarm during the last plant group. Resume only after both clear (2).
- An explicit nested album vanishes while its image is loading. No wider match or stale image (3, 4).
- Two cards share a backend. Swiping or disposing one leaves the other's picture, clock and HA series intact (2, 4).
- A different machine occupies the tapped tile position before Status opens. Never open the replacement or submit a claim (5, 6).

---

## Working map and checks

Run from the repository root in a named worktree. `R=components/ramka` and `N=$R/cards/ng` below are shell variables. Paths in file lists use those same roots. Tests beside JS modules use the module name with `.test.mjs` in place of `.js`. Reuse the existing fixtures in the named suites.

1 owns HA rendering, the store and Settings. 2 owns timing and lifecycle. 3 owns the pure draw and index reader. 4 joins 2 and 3 to render images. 5 owns machine selection and detail navigation. 6 connects 1, 2 and 5 to Home and Status. 7 verifies the complete surface. Keep intermediate commits local until every exposed control works.

- [ ] Confirm `python3 tools/agent_workspace.py check`, `git merge-base --is-ancestor 4db15dab HEAD` and clean status after integrating main. Install locked dependencies per [local development](../../LOCAL_DEVELOPMENT.md). Set `R=components/ramka` then `N=$R/cards/ng`.
- [ ] For each task run its focused command first with new assertions (red for the stated reason), then after implementation (green including existing cases). Before each named commit inspect the exact staged diff and run `git diff --cached --check && python3 tools/ci_scope.py --commit`. Require exit 0. Record this as local evidence only. Keep expensive branch checks for the reviewed revision per [CHECKS](../../CHECKS.md).

### 1. Restore safe preferences on fresh and existing screens

**Files** · Edit `$R/component.yaml`, `$R/templates/{package.yaml.j2,_ng-app.jinja}`, `$N/core/store.js`, `$N/pages/settings.js`, `$R/translations/{en,de,pl}.json`, `$R/{README,UPGRADE}.md`. Test `tests/test_ramka_ng.py` and the store and settings suites.

**Interfaces** · `createStore(config).read(hass)` adds `photo_mode` and `event_preview` to settings. `editRotation(ids: string[], id: string) → string[]` toggles one member without sorting the rest. Use existing `ctx.setOption`.

- [ ] Extend `test_ng_helpers_per_screen` for wall and ipad. Add negative renders without NG, photo_dir or calendar. Check optional references, contract, unchanged non-NG golden render and reset behaviour.

```python
assert ent("input_select", f"{s}_photo_mode")["options"] == ["separate", "interleaved"]
assert ent("input_select", f"{s}_event_preview")["options"] == ["follow_rotation", "show", "hide"]
assert "initial" not in ent("input_select", f"{s}_photo_mode")
```

- [ ] Add `seeded screen tolerates absent optional helpers` and `editing preserves custom order`. Keep the required-helper failure and preview-local writes. Test invalid values, no write on mount, one select call per explicit choice and length 255 accepted, 256 refused without truncation.

```js
assert.deepEqual([s.photo_mode, s.event_preview, s.missing], ["separate", "follow_rotation", []])
assert.deepEqual(editRotation(["plan","photos","air"], "status"), ["plan","photos","air","status"])
```

- [ ] Run `uv run pytest -q tests/test_ramka_ng.py` and `node --test "$N/core/store.test.mjs" "$N/pages/settings.test.mjs"`. Expect absent helpers and order mismatch.
- [ ] Declare both stable input_select helpers per matching NG screen, default by first option with restore enabled. Render only applicable references. Exclude exactly these optional keys from blocking `missing`. Keep the seed automation unchanged. Hide unavailable controls and use allowlisted defaults.
- [ ] Show selected order in Settings. Append on enable, remove on disable, deduplicate, retain unrelated IDs. Offer Status and Calendar only with sources. Explain separate vs interleaved, variable durations and reversal in all locales and document the opt-in sequence. Preserve #528 Frame entry.
- [ ] Rerun both commands, require green. Commit `Add optional NG Ambient preferences without reseeding screens`.

### 2. Give each screen one resumable pass

**Files** · Create `$N/core/ambient-pass.js` and its suite. Edit `$N/pages/{ambient,ambient-plants}.js`, `$N/ramka-app.js`, `$N/shell/timers.js`. Extend `$N/pages/{ambient,ambient-plants-plan}.test.mjs` and `$N/ramka-app.test.mjs`.

**Interfaces** · `plantDwells(count, pageMs) → number[]`. `createPass({now, schedule, cancel, refresh})` returns `sync(stops, revision)`, `hold(reason, active)`, `move(axis, delta)`, `snapshot()`, `destroy()`. A stop is `{key, page, dwellsMs: number[]}`. Snapshot is `{passId, key, view, remainingMs}`. Inject monotonic milliseconds and timeout functions. The revision tracks intentional list, mode or screen changes, excluding ordinary readings.

- [ ] Test `plant groups never wrap early` and `overlapping holds preserve the final group` with a fake clock. Also test 0, 6, 12 plants, invalid page_s, manual reset, count shrink and no orphan timeout.

```js
assert.deepEqual(plantDwells(11, 10000), [10000,10000])
assert.deepEqual(plantDwells(13, 10000), [10000,10000,10000])
assert.deepEqual(plantDwells(7, 6000), [6000,14000])
// Pause at 17 s in an 11-plant stop, release sheet then alarm after a long wait.
assert.deepEqual([pass.snapshot().view, pass.snapshot().remainingMs], [1,3000])
```

- [ ] Run `node --test "$N/core/ambient-pass.test.mjs" "$N/pages/ambient.test.mjs" "$N/pages/ambient-plants-plan.test.mjs" "$N/ramka-app.test.mjs"`. Expect missing pass and lost remainder.
- [ ] Replace rotating intervals with one deadline. Use 20,000 ms per normal stop, six plants per view and 10,000 ms fallback. Preserve manual plant paging when rotation is off. Address the mounted handle for gestures, avoiding module-global live targets. Reconcile current stop by key. Advance once at expiry, reset on vertical navigation, reset current view time on horizontal navigation. Preserve startup overview when omitted, empty layout, music in rotation and swipe out of takeover.
- [ ] Keep the pass on the app instance across Dashboard remount. Combine independent holds for Dashboard, takeover, sheet, hidden document, local enlargement and timer dialog. Notify on dialog transitions in `screenTimers`, including automatic alarms. A running badge alone has no hold. Cancel pending callbacks on first hold, resume only on final release. Dispose on off, reload, screen replacement or teardown. Never catch up missed turns.
- [ ] Exercise repeated HA updates, two mounted cards, timer badge vs alarm, Dashboard return, removed stops and rotation off. Rerun the command, require green. Commit `Preserve visible Ambient time across interruptions and plant groups`.

### 3. Plan breaks and draw from one eligible album

**Files** · Create `$N/core/ambient-album.js` and its suite. Extend `$N/widgets/photo-caption.js` and its suite. Read `$R/shell/ramka_index.py` for the index shape.

**Interfaces** · `boundaries(ids: string[]) → number[]` counts preceding information stops. `splitPhotos(count, slots) → number[]`. `drawAlbum(entries, selection, previous, slots, random) → {album, groups, reserve} | null`, where selection is validated `{all, chosen}`, groups hold indexed entries and reserve holds unused entries of the same album. `readIndex(url) → Promise<Entry[]>` shares the caption cache and in-flight fetch. Keep existing `loadIndex` callers working.

- [ ] Add `interior boundaries and short albums`, `nested selection never widens` and `two subscribers share an in-flight read`. Include reordered and missing anchors, duplicate paths, a selected folder absent from the index and a long path with an indexed stand-in.

```js
assert.deepEqual(boundaries(["overview","climate","air","status","plants","plan"]), [3,5])
assert.deepEqual([0,1,2,3,4,5,8].map(n => splitPhotos(n,2)), [[],[1],[2],[3],[2,2],[2,3],[2,3]])
assert.deepEqual(splitPhotos(8,1), [3])
assert.equal(drawAlbum(entries, {all:false,chosen:["Missing"]}, null, 2, () => 0), null)
```

- [ ] Run `node --test "$N/core/ambient-album.test.mjs" "$N/widgets/photo-caption.test.mjs"`. Expect missing draw and shared reader.
- [ ] Exclude Photos before finding boundaries. Use Air and Plants only if both are interior and ordered. Else round one and two thirds, clamp to interior, deduplicate. Two information stops give one boundary. Fewer retain separate mode. Use the first boundary for a single short batch.
- [ ] Validate readable album metadata. Honor explicit all, legacy known empty selection and the most specific selected folder by segments. Group all by top-level folder. Unknown or malformed selections fail closed. Use original folder for membership and unique indexed path for display. Choose album uniformly, avoiding the previous one if possible. Shuffle once without replacement using injected randomness. Test unequal album sizes with fixed random values and exclude similarly prefixed siblings.
- [ ] Share validated index reads, distinguishing pending, failed and successfully empty. Preserve caption refresh timing. Test a failed fetch followed by recovery. Rerun the command, require green. Commit `Plan Ambient breaks from one permitted album per pass`.

### 4. Play the batch without advancing HA

**Files** · Edit `$N/pages/{ambient,ambient-photos,ambient-cards}.js`, `$N/widgets/{photo-card,photo-caption}.js`, `$N/ramka-app.js`. Create `$N/pages/ambient-batch.js` and its suite. Extend `$N/pages/{ambient,ambient-screens}.test.mjs`, `$N/widgets/photo-card.test.mjs`.

**Interfaces** · Consume tasks 2–3. `createBatch({readIndex, random, refresh})` exposes `sync(ctx, passId, ids)`, `atBoundary()`, `picture(key, view)`, `failed(key, view)`, `destroy()`. `picture` returns a validated local URL and entry or null. Use unique stop keys `break-1`, `break-2`, both with page `photos`. Keep ordinary `photos` on its existing path.

- [ ] Add `two complete passes without shared writes`, `revocation beats load completion` and `late index waits until next pass`. Log visible transitions from the fake clock, including plant groups, at 10 s per picture. Include one manual peer, one rotating peer and a teardown during preload.

```js
assert.deepEqual(firstPassSeconds, [0,20,40,60,70,80,100,110,120,130,140,150,170])
assert.equal(new Set(fullScreenPaths).size, 5)
assert.equal(homePath, fullScreenPaths[0])
assert.equal(photoStepCalls.length, 0)
assert.equal(revokedRoot.querySelector("img[src]"), null)
```

- [ ] Run `node --test "$N/pages/ambient-batch.test.mjs" "$N/pages/ambient.test.mjs" "$N/pages/ambient-screens.test.mjs" "$N/widgets/photo-card.test.mjs" "$N/pages/photos.test.mjs"`. Expect absent breaks and wrong Home image.
- [ ] Start one batch on the first information stop only when rotating with Photos selected, interleaved enabled and at least two information stops. Accept a cached validated index or first successful load before the first break. If still pending there, omit both breaks. Keep one choice through backward navigation. On wrap choose again. Reconcile inserted stops by key and show separate stop and picture progress. Keep the original order and shared series for separate mode and manual Photos.
- [ ] Validate the configured same-origin `/local/` index and each relative photo path before fetching. Reject absolute, external, traversal, encoded separator and malformed paths. Encode segments once. Use `photo-fill.js` and shared caption logic with the indexed entry. Home previews picture one without consuming it. Use HA seconds (3–120, fallback 10). Load only current and next. Retry a failed slot once from the same reserve, then skip. Never leave an empty break or reveal the shared image as fallback.
- [ ] Bind callbacks to pass and selection revision. On loss of access, selection change or teardown clear both layers, captions, enlargement and outstanding listeners immediately. Reject late results. Resume photo eligibility next pass. Stop HA image updates from overwriting local pictures. Test horizontal navigation resetting dwell, vertical skip and tap enlarging the same picture with a route to manual Photos. No background photo steps.
- [ ] Rerun the command, require green including separate mode, rotation off and missing sources. Commit `Render local photo breaks and preserve the shared slideshow`.

### 5. Share machine eligibility and route to the right detail

**Files** · Edit `$N/pages/{status,controls}.js`, `$N/ramka-app.js` and their suites. Reuse `$N/widgets/base.js` and `$R/cards/lib/printer.js`.

**Interfaces** · In `status.js`, expose `visibleStatusTiles(ctx) → Tile[]`, `quickTargets(ctx) → Target[]`, `resolveTarget(ctx, target) → Tile | null` with `Target = {kind: "dish" | "printer", entity: string}`. Share `openMachine(ctx, tile, trigger, onClose)` across Dashboard consumers. In the app, `_goMachine(target)` holds one request until a fresh Status mount confirms its identity.

- [ ] Add `failed printer wins without reordering kinds`, `claim needs explicit confirmation`, and `reordered or denied target cannot open a neighbour`. Exercise available, hidden, unreadable, unknown, offline, cleared, finished, cancelled, paused, pending duty, claimed and empty-cycle states.

```js
assert.deepEqual(quickTargets(ctx).map(t => t.kind), ["dish","printer"])
assert.equal(resolveTarget(afterRemoval, tapped), null)
assert.equal(resolveTarget(afterReorder, tapped)?.entity, tapped.entity)
assert.equal(claimCalls.length, 0)
```

- [ ] Run `node --test "$N/pages/status.test.mjs" "$N/pages/controls.test.mjs" "$N/ramka-app.test.mjs"`. Expect missing targeting and delayed navigation failures.
- [ ] Filter `tilesOf` through screen visibility, configured capabilities and current readable sources, including individual items within grouped lights. Retain honest offline/unknown values for readable tiles. Use `dishOf(...).needs` with the existing duty read and `printerStatus` keys running, pause and failed. Select at most one per kind, failures first within kind, then configured order. Require Status membership for Home shortcuts only. Preserve ordinary Dashboard and Controls access.
- [ ] Reuse `faceOf`, existing duty subscription and detail logic from `mountMachine`. Capture intended identity on tap. Navigate through the existing Dashboard/Status route. After mount re-read current state, eligibility and identity before opening. Resolve the current tile ID only then. Consume once. Cancel on navigation elsewhere, lost rights, state change invalidating the shortcut or teardown. Never dispatch a synthetic click or record a claim on entry. Keep swipe suppression and modal focus.
- [ ] Rerun the command, require green including existing Controls, empty-cycle and statistics flows. Commit `Resolve Ambient machine requests against live Dashboard Status`.

### 6. Lay out Status and the Home shortcuts

**Files** · Create `$N/pages/ambient-status.js` and its suite. Edit `$N/pages/{ambient,ambient-cards,ambient-near,ambient-far}.js`, `$N/ramka-app.js`, `$R/translations/{en,de,pl}.json`. Extend `$N/pages/{ambient,ambient-screens}.test.mjs` and `$N/ramka-app.test.mjs`.

**Interfaces** · Register `ambient-status` with `available(ctx)`, `title(ctx)` and `mount(host, ctx)`. `eventVisible(ctx) → boolean` affects Home only. Consume tasks 1, 2 and 5. Use the current page handle's entity dependencies and registry updates for immediate redraws.

- [ ] Add `preview independent of rotation`, `shortcuts disappear without moving the deadline`, `all readable details reachable after collapse`. Verify far, near, empty, neither device, both devices, registry arriving late and lost access. Use synthetic fixtures with calendar configured and omitted from the rotation.

```js
assert.deepEqual(["follow_rotation","show","hide"].map(mode => eventVisible(withMode(mode))), [false,true,false])
assert.equal(stepsOf(ctx).includes("calendar"), false)
assert.equal(root.querySelectorAll("[data-machine-target]").length, 2)
assert.deepEqual(reachableEntities.sort(), permittedEntities.sort())
```

- [ ] Run `node --test "$N/pages/ambient-status.test.mjs" "$N/pages/ambient.test.mjs" "$N/pages/ambient-screens.test.mjs" "$N/ramka-app.test.mjs"`. Expect absent Status registration and missing preview.
- [ ] Render dishwasher and printer first, then ordered power, openings, lighting and remaining summaries. Preserve order inside groups. Collapse secondary content to a labelled full Status entry before clipping. Never sum unknown values as zero. Skip unavailable stops. Keep Dashboard detail access for every permitted item.
- [ ] Mount up to two labelled buttons on near and far Home using task 5. Reclaim the row when empty. Intercept activation before the generic Ambient tap handler. Change preview visibility independently of Calendar membership, respecting existing empty-list semantics and source access. Tap opens Calendar. Keep notices, clock, timer and Pilot entry intact. Subscribe to changes without restarting the pass.
- [ ] Rerun the command plus `uv run pytest -q tests/test_ramka_ng.py`. Require green. Commit `Show Ambient Status and contextual Home actions`.

### 7. Prove the complete experience and the way back

**Files** · Extend `tools/ramka_ng_browser_check.mjs`, `$N/testing/harness.html`, `$N/testing/fixture-hass.mjs`, `docs/HOME_STAGING.md` and `$R/{README,UPGRADE}.md`. Keep private results outside Git.

**Interfaces** · Add deterministic Chrome cases named `ambient-c-<scene>-<theme>-<size>`. Scenes cover Home with two actions, Status, a break with caption, final plant group and empty selection. Reuse the matrix and existing layout assertions.

- [ ] Add a failing browser case before wiring the fixture. For `ambient-c-home-dark-1100x600` require two targets, readable event and timer pill and no overlap. Assert `rect.bottom <= stage.bottom` and `rect.right <= stage.right` for each required element. Also check visible widths, heights, clipped text and left/top bounds.
- [ ] Run `node tools/ramka_ng_browser_check.mjs --out "$SHOTS" --only ambient-c-home-dark-1100x600` with a fresh private output directory. Expect missing targets before fixture wiring. Add deterministic fictional states, no external images. Rerun for exit 0 and inspect the picture. Cover light and dark, 1100×720, 1100×600 and 820×1180. Keep the matrix small by pairing complementary scene and viewport cases. Run the full combination in staging.
- [ ] Run `uv run tools/catalog_check.py --strict`. Verify a fresh fictional profile with `uv run tools/dev-home.py up --name ambient-c` then `uv run tools/dev-home.py check --name ambient-c` in a previously unused instance. Check startup and package/blueprint logs, helpers on two screens and restart persistence. Stop via `uv run tools/dev-home.py down --name ambient-c` and clean up only owned state per local workflow. Separately upgrade a staged, already-seeded profile with non-default preferences. Confirm no seed reset or unsolicited option write.
- [ ] On each of two isolated installation profiles use its own sources, permissions and client. Capture two injected-clock loops per mode plus a real-time pass per mode. With the example list and 10 s pictures expect separate 140 s and interleaved 170 s. Verify 6+5 plants, interrupted last group, pager, gestures, music, sheet, alarm, access loss, no cross-client writes, both open dialogs and all permitted Status items. Compare a second manual client to a control run of HA's own tick. Record deviations and restore staging.
- [ ] Revert to separate, previous order and preview. Confirm current shared slide, manual Photos, Calendar, Classic, #528 timer header and Settings entry. Document the evidence procedure and reversal. Commit `Exercise Ambient layouts and document adoption and rollback`.
- [ ] Fetch main, run `python3 tools/ci_scope.py --plan`, obtain independent review at the exact revision and resolve findings. Run `python3 tools/ci_scope.py` once on the final clean revision. Expect broad scope from the manifest and browser harness. Check HA logs and actual Chrome execution, record SHA, skips and evidence. Recheck after code or base changes. No PR until authorized and green. Request human review from `docere-priv` on the ready PR.
- [ ] After separate release and deployment approval verify actual wake, audio, reconnect and native panel access on the paired client. Keep release numbering and installed preferences out of this implementation plan's commits. Do not claim device verification from browser results.
