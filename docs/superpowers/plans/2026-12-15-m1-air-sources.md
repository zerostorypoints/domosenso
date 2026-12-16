# M1 Air Sources Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Follow one selected air measurement through NG, Ambient and Recorder, and prove that an independent assistant request identifies the same authorized source or declines attribution.

**Architecture:** HA supplies entity, device, area, state, permissions and history. Ramka preserves configured groups and resolves them once for its views. Frame HA evaluates its own grants against the same synthetic cases, with no runtime dependency between clients.

**Tech Stack:** HA Container 2026.12.2, YAML, Jinja, Python 3.11.4+ with uv and pytest, ES modules, Node 22+, node:test, happy-dom and the existing Playwright Chromium harness.

**Spec:** Read [the approved M1 design](../specs/2026-12-15-m1-air-sources-design.md) alongside this plan. The public input contract follows in Task 1.

## Global Constraints

- Retain Ramka's HA minimum `2026.9`. Use the pin in `tools/dev_home/runtime.py` for proof. Add no hardware, firmware, APK, HACS package, database, service or model.
- Keep Classic as default and functional with Frame HA disconnected. Preserve layout and attention IDs, helper meanings, thresholds, alarms, grants, subject IDs and `air.v1`.
- Keep existing mappings, lists and shared room inputs valid. Only a list item can opt into `station`. No changes to the shared home schema.
- Only fictional inputs enter the catalog. No household IDs, user data, registry dumps, access tokens or signed browser traces in Git. No deployment or publication under this plan.
- Use English source and localized EN, Swiss Standard German (ss) and PL copy. Keep any future website copy in draft until Release CI produces a tag. Website impact now is documentation only.
- M1 ends at isolated proof and rollback. M2 owns native Frame/Pilot, offline tablet, installer, backup restore and any migration decision. Additional PM fractions and new automation rules stay out.

## Review Focus

1. **R1** Two labels normalize to the same slug. Renaming, translating or reversing them cannot swap histories (Tasks 2–4).
2. **R2** Two connections expose identical entity strings and values. A choice, cache hit or evidence ID must remain local (Tasks 4, 5, 7).
3. **R3** An authorization or visibility change arrives during an outstanding request. Its eventual result cannot restore hidden information (Tasks 5, 7).
4. **R4** One board serves two disjoint groups, or only part of a group has device evidence. Preserve valid splits and withhold unsupported scores and room claims (Task 3).
5. **R5** Equal readings surround an outage, move or sensor replacement. Keep the break and never infer continuity from equality (Tasks 3, 5, 8).

---

## File map and order

| Work | Owner and boundary | Exit evidence |
|---|---|---|
| 1 → 2 | Catalog contract, fixture and Ramka templates | Real rendered config including old inputs |
| 3 → 4 → 5 | NG data, Air/Ambient, then history | One authorized channel from tap to request to chart |
| 6 → 7 | Catalog bindings, then separate Frame HA compatibility test | Policy coverage, actual evidence or bounded refusal |
| 8 | Isolated HA and browser | Before, candidate, restored, each with version and results |

The selection in the browser and the assistant query are independent. Compare their results only after each has resolved its own access.

```mermaid
flowchart LR
    Fixture["Synthetic groups + HA states"] --> Render["Render catalog candidate"]
    Render --> NG["NG room and station"]
    NG --> Detail["Reading and Recorder request"]
    NG --> Ambient["Ambient and return"]
    Render --> Policies["Per-entity limits"]
    Policies --> Bridge["Frame HA + endpoint grants"]
    Bridge --> Answer["Authorized evidence or limited answer"]
    Detail --> Proof["Check expected entity and scope"]
    Answer --> Proof
    Ambient --> Proof
    Proof --> Restore["Restore prior version and verify"]
```

Plan one catalog PR with reviewable commits. Task 6 can start after 2. Run 7 against the exact candidate output from 6. A necessary Bridge fix gets a separate decision and review in its own repository. No shared library or second catalog PR is required.

Commands run from the catalog root except Task 7. Set `NG=components/ramka/cards/ng`. Start in an owned linked worktree, run `python3 tools/agent_workspace.py check` and follow [agent workflow](../../AGENT_WORKFLOW.md). Prepare `uv sync --frozen` and `npm ci`. Keep failing tests local until the corresponding fix passes. Before **each** catalog commit, stage the named files, inspect `git diff --cached --check` and run the following. Re-run after edits. Record scope and omissions. A manifest change means full checks. Commit examples assume the checks above run between `git add` and `git commit`. Use bash for the examples.

```sh
git fetch --no-tags origin main && python3 tools/ci_scope.py --plan && python3 tools/ci_scope.py
```

### Task 1: Freeze the source contract and reproduce the fault

**Files:**
- Create `.ai/specs/SPEC-090-2026-12-15-ramka-air-sources.md` (next free number and date at execution, verify before writing).
- Create `tests/fixtures/ramka-air-sources.json`. Test in `tests/test_ramka_ng.py` and `components/ramka/cards/ng/widgets/air-data.test.mjs`.

**Interfaces:** Consume `demo_inputs()` and `render_all(tmp_path, inputs, home=None)`. Produce fixture keys `air` (exact list in the design), `states` (entity → value and unit), `cases` (request → permitted entity or reason), `co2Replay` (ppm list). Load JSON in Python and Node directly. Use the same bytes in Task 7.

- [ ] **Step 1: Draft the numbered contract with the repository's write-component-spec skill.** Recheck main, list optional `station`, slug `^[a-z0-9_]+$` following screen IDs, uniqueness within a profile, explicit conflict diagnostics, absence semantics and upgrade path. Include SPEC-042 and SPEC-032, unchanged Classic and the HA placement decision. Show the short summary for human approval before modifying the public input. Record the decision in the spec. The following characterization uses legacy input only and can proceed during review.

- [ ] **Step 2: Write the fixture and a characterization.** Window has CO₂ 711 ppm, PM2.5 7 µg/m³ and score 88 /100. Desk has PM2.5 33 µg/m³ and VOC 190 index. Bedroom has CO₂ 1133 ppm. Include Office PM2.5 → `choose`, Desk PM2.5 → `sensor.office_desk_pm`, Bedroom PM2.5 → `absent` and revoked Desk → `denied`. Copy the seven values from Task 5. In `test_m1_legacy_groups` strip `station` and set `inputs = {**demo_inputs(), "air": groups}`.

```python
card = render_all(tmp_path, inputs)["ramka-ng.en.yaml"]["views"][0]["cards"][0]
assert [r["label"] for r in card["air"]["rooms"]] == ["Window", "Desk", "Bedroom"]
assert [t["entity"] for t in card["air"]["rooms"][1]["tiles"]] == [
    "sensor.office_desk_pm", "sensor.office_desk_voc"]
```

- [ ] **Step 3: Reproduce before fixing.** Run `uv run pytest -q tests/test_ramka_ng.py -k m1_legacy` (pass). In the existing “room tiles” test temporarily assert both calls for `"a"` return `[]`, including `src.rooms.slice(0, 1)`. Run `node --test "$NG/widgets/air-data.test.mjs"`. Use a second run with only the one-room assertion changed. Capture the foreign NOx and one-room failure. Keep the new expectations for Task 3, outside this commit. Verify a PM-only room is absent from the baseline CO₂ room list even though the render contains its tiles. Verify reversed groups also lose no tiles at render.

- [ ] **Step 4: Commit the approved specification and passing characterization.** Set `SPEC` to the actual numbered file. Keep the red patch separate locally and reapply in Task 3 so the commit gate runs on green code. Use only the approved contract for implementation.

```sh
git add "$SPEC" tests/fixtures/ramka-air-sources.json tests/test_ramka_ng.py
git commit -m "Specify air station identity and pin legacy render cases"
```

### Task 2: Preserve station hints through the real render

**Files:**
- Modify `components/ramka/component.yaml`, `components/ramka/templates/_home.jinja` and `components/ramka/templates/_ng-app.jinja`. Inspect `components/ramka/templates/_ng.jinja` for layout-only keys.
- Modify `components/ramka/README.md` and `components/ramka/UPGRADE.md`. Test `tests/test_ramka_ng.py`, `tests/test_ramka_render.py` and existing `tests/test_ramka_home.py`.

**Interfaces:** Consume the approved list. Produce `card.air.rooms[] = {room, label, station?, tiles, score?}`. `room` is the maintained room or null. Preserve the existing `tiles[].entity`, levels, units, show helpers, events and score shape. Static render cannot confirm HA devices.

- [ ] **Step 1: Add test_m1_station_render and test_m1_station_conflicts.** Using the card extraction above assert the following for both orders and labels “Air A” and “Air-A” (R1).

```python
assert {r["station"]: r["room"] for r in card["air"]["rooms"] if "station" in r} == {
    "desk": "office", "window": "office"}
with pytest.raises(Exception, match=r"air\[0\].*air\[1\]"):
    render_all(tmp_path / "duplicate", {**inputs, "air": [groups[0], dict(groups[1], station="window")]})
```

- [ ] **Step 2: Extend the input matrix.** Reject null, empty, non-string, `"Desk 1"`, mapping-level keys and duplicate explicit entity assignments. Preserve unkeyed legacy groups, missing room → null, inherited room → real key, explicit input precedence and unchanged Classic files with and without optional keys. Run `uv run pytest -q tests/test_ramka_ng.py tests/test_ramka_render.py -k m1`. Expect missing station and missing validation failures.

- [ ] **Step 3: Implement list validation inside _home.jinja before the union.** Use existing `fail` with offending paths and a correction. Preserve `merged.air_rooms` and `merged.air`. Pass through the optional key in `_ng-app.jinja`. Keep `ng_air_keys` for existing UI and attention. Never use a label-derived Home row as verified location.

- [ ] **Step 4: Document and verify compatibility.** Add the list field to the manifest, select the next additive minor (0.44.0 if still on 0.43.0), show input with and without the key, migration of ambiguous groups and restore of saved old inputs. Recheck [compatibility](../../COMPATIBILITY.md) before proceeding if a stable surface changes. Run `uv run pytest -q tests/test_ramka_ng.py tests/test_ramka_render.py tests/test_ramka_home.py`. Expect green, including golden tests. Investigate every golden difference before accepting it.

- [ ] **Step 5: Commit the additive render.**

```sh
git add components/ramka/{component.yaml,README.md,UPGRADE.md,templates/_home.jinja,templates/_ng-app.jinja} tests/test_ramka_{ng,render}.py
git commit -m "Preserve optional air station keys without changing Classic helpers"
```

### Task 3: Resolve room, station and channel without fallback

**Files:**
- Modify `components/ramka/cards/ng/widgets/air-data.js` and `components/ramka/cards/ng/widgets/air-data.test.mjs`. Add a renderer-to-Node assertion in `tests/test_ramka_ng.py`.
- Inspect `components/ramka/cards/ng/core/context.js` for the available HA context.

**Interfaces:** Extend `airSources(config = {}, metadata = {}) → Sources`. Add `sources.stations` with `{key, label, room, channels, binding}`. Each channel retains entity, metric, unit, digits, show and limits. The binding is a fingerprint of membership, verified identity and placement. `metadata[entity]` may contain `registryId, deviceId, entityArea, deviceArea, fromMs`. Add pure `resolveAir(src, request, allowed) → {status, choices, channel}`. Request is `{room, station, kind}` with nullable room and station. `allowed(entity) → boolean` consults the current view. Status is `selected | choose | absent | denied | conflict`. Only selected carries a channel. Never return denied IDs in choices.

- [ ] **Step 1: Restore the failing room assertions.** Include reversed lists, missing area, the one-room subset and a second CO₂ sensor. In `test_m1_render_to_node` pipe the real `card` JSON to a Node ES module via stdin in a subprocess, import `airSources` and `resolveAir` from the file above, and assert the fixture cases on that output. For “M1 resolves a single channel” use the rendered shape with both explicit keys.

```js
const pm = { room: "office", station: null, kind: "pm2_5" }
const all = () => true
assert.equal(resolveAir(src, pm, all).status, "choose")
assert.equal(resolveAir(src, { ...pm, station: "desk" }, all).channel.entity, "sensor.office_desk_pm")
assert.equal(resolveAir(src, { ...pm, room: "bedroom" }, all).status, "absent")
assert.equal(resolveAir(src, { ...pm, station: "desk" }, id => id !== "sensor.office_desk_pm").channel, null)
```

- [ ] **Step 2: Pin identity and placement.** Test “M1 groups by evidence” both with keys and with keys removed. Reversal and relabeling preserve keys, changing membership invalidates the fallback (R1). Assert `new Set(split.stations.map(s => s.key)).size === 2` for disjoint keyed groups on one board. Split legacy verified devices, isolate uncertain channels and withhold unrelated scores (R4). Assert `moved.binding !== original.binding` on area or registry replacement (R5). Entity area beats device area. Conflict with a maintained room excludes room claims. No area plus maintained room works. A label alone leaves `room === null`. Test wrong unit and mismatched metric cannot become a rated channel. Reject a new explicit group spanning conflicting verified devices. Unavailable state alone never establishes denial.

- [ ] **Step 3: Run the red checks.** Run `node --test "$NG/widgets/air-data.test.mjs"` and `uv run pytest -q tests/test_ramka_ng.py -k m1_render_to_node`. Expect missing resolver or wrong attribution. Inspect available registry fields with an ordinary viewer in the existing isolated demo (`uv run tools/dev-home.py up --name m1probe` for a fresh name, then `uv run tools/dev-home.py reset --name m1probe --confirm m1probe` after verifying ownership). Use the prerequisites in Task 8. Record unavailable fields and exercise the fallback. No admin-only fetch.

- [ ] **Step 4: Implement the resolver and adapt tilesOf, roomTiles and scoreTile.** Scope identity to this profile. Use namespaced explicit key, then uniquely verified device, then canonical sorted metric/entity pairs for an unambiguous declared group. Keep registry identity and effective room in the binding fingerprint. Use only confirmed area mappings. Deduplicate the same Home CO₂ entity, retain extra CO₂ and PM-only groups. Preserve legacy Home-only rows without inferring placement from layout keys. Reject conflicting explicit assignments before candidate activation. Never transfer a score between stations. Remove both first-item shortcuts. Keep existing call sites working for unambiguous input. During this step keep a legacy singular score only when uniquely attributable. Remove its last use in Task 4.

- [ ] **Step 5: Verify and commit.** Repeat the two test commands in Step 3 and run `node --test "$NG"/{widgets/air-*,pages/air,pages/ambient*}.test.mjs`. Expect green. Adjust old assertions that explicitly demand foreign readings in their owning tests and stage those paths too. Keep positive coverage of the single-group UI.

```sh
git add "$NG/widgets/air-data.js" "$NG/widgets/air-data.test.mjs" tests/test_ramka_ng.py
git commit -m "Resolve air channels by verified group and remove cross-room fallbacks"
```

### Task 4: Carry the selection across Air and Ambient

**Files:** Under `components/ramka/cards/ng/` modify `pages/air.js`, `pages/ambient-air.js`, `widgets/air-rooms.js`, `widgets/air-readings.js`, `widgets/air-chart.js`, `ramka-app.js` and `core/context.js`. Test `pages/air.test.mjs`, `pages/ambient-screens.test.mjs`, `widgets/air-readings.test.mjs` and `ramka-app.test.mjs`. Modify `components/ramka/translations/{en,de,pl}.json`.

**Interfaces:** Consume `resolveAir`. Extend `makeContext` with an optional `airSelection` argument. The mounted app owns `ctx.airSelection = {room, station, kind, binding}` per connection, user, screen and profile. Pass `selection()` and `onSelect({room, station, kind})` to the chooser and readings. `reading()` supplies the resolved tile or null to the existing chart. No storage in HA, localStorage or the assistant.

- [ ] **Step 1: Add “M1 select Desk and return” using mountPage, shadow and flush.** Select Office, require labeled choices, click Desk then PM2.5. Verify after 4 h → 24 h → Ambient → Air via the app test. Repeat after reversal and a second screen mount (R1, R2).

```js
assert.equal(shadow(".air-reads").querySelector('[data-k="co2"]'), null)
assert.match(txt(shadow(".air-reads")), /33/)
assert.match(txt(shadow(".air-chart").querySelector("[data-title]")), /Desk/)
assert.doesNotMatch(txt(shadow(".air-rooms").querySelector("[data-air-note]")), /88/)
```

- [ ] **Step 2: Test “M1 Ambient labels competing sources”.** Read `visibleLabels` from the mounted Ambient station captions. Assert `visibleLabels.includes("Desk")` and `visibleLabels.includes("Window")` in a layout with room for both. On compact layouts keep the producer label with each ranked tile. Test PM-only with zero CO₂ rooms. A reload loses the session choice and asks again when ambiguous. Run `node --test "$NG"/{pages/air,pages/ambient-screens,widgets/air-readings,ramka-app}.test.mjs`. Expect missing chooser and lost selection.

- [ ] **Step 3: Implement the chooser and view lifetime.** Add a labeled station control in the room widget, accessible pressed state, `data-air-note` on the footnote and an explicit empty state for ambiguity. Use existing valid preferences only. A station key identifies a source without setting a preference. On an intentional room change clear the prior station and pick a unique channel where possible. A missing or unavailable selected source never switches to its sibling. Reconcile selections by stable binding after a reorder. Invalidate the choice on replacement, a conflicting move or a profile change. Use the chosen score in the note, place the station next to the metric in the chart, and label whole-home summaries separately. Derive Ambient from all eligible groups before ranking. Do not overwrite the selection on an Ambient tick.

- [ ] **Step 4: Localize and verify.** Add chooser, unknown placement, conflict, history unavailable and source-history text to all three dictionaries. Run Step 2 again, then `npm test`. Expect green with no raw UI literals or regressions in routes and legacy layouts.

- [ ] **Step 5: Commit the working interaction.**

```sh
git add "$NG"/pages/{air.js,air.test.mjs,ambient-air.js,ambient-screens.test.mjs} "$NG"/widgets/{air-rooms.js,air-readings.js,air-readings.test.mjs,air-chart.js} "$NG"/{ramka-app.js,ramka-app.test.mjs,core/context.js} components/ramka/translations/{en,de,pl}.json
git commit -m "Keep the chosen air station across range changes and Ambient"
```

### Task 5: Bind history and pending responses to the selected channel

**Files:** Under `components/ramka/cards/ng/` modify `widgets/air-data.js`, `widgets/air-chart.js`, `widgets/history.js`, `widgets/air-readings.js`, `pages/air.js` and `pages/ambient-air.js`. Test `widgets/{air-data,air-chart,history}.test.mjs` and `pages/air.test.mjs`. Verify `components/ramka/cards/lib/air-trend-data.test.mjs`.

**Interfaces:** Append optional `scope` to `airSeries(hass, entity, events, hours, now, scope)` and `hourly(hass, ids, now, scope)`. Preserve existing promise results. Scope contains `binding, epoch, fromMs`. Partition by actual connection and user even when scope is omitted. Use a fresh epoch on access, visibility or binding changes.

- [ ] **Step 1: Write “M1 cache and pending isolation”.** Record `hass.callWS` with a deferred Office reply. Switch to Bedroom, fulfill Office last. Filter `history/history_during_period` separately from `recorder/statistics_during_period`. With no overlays expect the following.

```js
assert.deepEqual(history.at(-1).entity_ids, ["sensor.bedroom_co2"])
assert.doesNotMatch(txt(shadow(".air-chart")), /Desk|Window/)
assert.notEqual(airSeries(a, id, [], 4, now), airSeries(b, id, [], 4, now))
assert.notEqual(hourly(a, [id], now), hourly(b, [id], now))
```

- [ ] **Step 2: Test the failure matrix.** Use two connections with identical IDs and two users on one connection (R2). Revoke, hide, change overlay rules with unchanged event IDs, change range and destroy while waiting (R3). Assert `svg.querySelectorAll("path").length === 0` when the selection is cleared and no restricted note, legend, spark or late cache write remains. In “M1 equal values across a gap” assert `stretches([{t:1,v:33},{t:2,v:null},{t:3,v:33}],0,4,100).length === 2` (R5). Reject history while retaining live 33. An absent metric has no tile, unavailable has a gap, zero remains zero.

- [ ] **Step 3: Pin the NG display boundary.** In “M1 CO2 replay” use the fixture values and run the checks below. Expect cross-connection reuse to fail the new isolation assertions on the baseline. The threshold characterization should already pass.

```js
assert.deepEqual([799,800,801,1199,1200,1201,1200].map(v => levelOf(v, {raised:800, high:1200})),
  ["good","good","raised","raised","raised","high","raised"])
```

```sh
node --test "$NG"/widgets/{air-data,air-chart,history}.test.mjs "$NG/pages/air.test.mjs" components/ramka/cards/lib/air-trend-data.test.mjs
```

- [ ] **Step 4: Scope caches and results.** Include range, binding, entity, allowed overlay sources and rule signature. Keep 5 min success and 30 s failure reuse for identical requests. Guard chart `asked`, `dataKey`, hourly `ROWS` and Ambient callbacks against old epochs. When a visible state disappears, invalidate displayed data immediately. Keep an unavailable state distinct from a revoked grant. Record any client-side inability to detect a permission change as a blocked case. Check visibility and permissions again before drawing. Clear prior artifacts immediately on invalidation. A same-source refresh may retain its valid line. No stable connection identity means no cross-instance reuse.

- [ ] **Step 5: Separate source history from placement.** Offer authorized source history for both ranges. Without a verified start, label it as source history even after reload. Bound any room-specific annotation to `fromMs`. For known replacement, split at that instant, exclude the prior device from the current series and clear hourly summaries crossing the boundary. Never derive a move date from Recorder. Verify only the selected measurement and permitted overlays enter the detailed request. Rerun Step 3, expect all green.

- [ ] **Step 6: Commit the isolation fix.**

```sh
git add "$NG"/widgets/{air-data,air-chart,history}.{js,test.mjs} "$NG/widgets/air-readings.js" "$NG"/pages/{air.js,air.test.mjs,ambient-air.js}
git commit -m "Isolate air history by HA session and invalidate superseded requests"
```

### Task 6: Emit one applicable policy per measurement

**Files:** Modify `components/ramka/templates/assistant-bindings.yaml.j2` and `tests/test_assistant_bindings.py`. Compare `components/ramka/templates/{_air-policy,_home}.jinja` and `components/climate-air/templates/assistant-bindings.yaml.j2`. Create `tests/fixtures/ramka-air-bindings.json` from the real candidate render for offline reader replay.

**Interfaces:** Existing `component_bindings(component, inputs) → dict` and `air_policies(inputs, air_limits()) → list[dict]`. Export `{own, shared, climate}` containing parsed bindings for both Ramka threshold modes and a compatible single-group climate-air input. This is test data only.

- [ ] **Step 1: Add test_m1_air_policy_coverage.** For `inputs = {"prefix":"frame", "air":groups}` compare all metric/entity/unit tuples in both orders. Also render each single group independently through climate-air to check its field entities without broadening its input format.

```python
rows = air_policies(inputs, air_limits())
assert len(rows) == 6
assert {p["entity"] for p in rows if p["metric"] == "pm2_5"} == {
    "sensor.office_window_pm", "sensor.office_desk_pm"}
assert {p["entity"] for p in rows if p["higher_is_better"]} == {"sensor.office_window_score"}
assert [s["kind"] for s in component_bindings("ramka", inputs)["subjects"]] == ["frame"]
```

- [ ] **Step 2: Add test_m1_threshold_owner.** Assert `co2["helpers"]["raised"] == "input_number.frame_air_co2_raised"` for own and `co2["helpers"]["raised"] == "input_number.climate_air_co2_fair"` for shared. Compare the second helper and all other IDs with the rendered NG policy. Run `uv run pytest -q tests/test_assistant_bindings.py -k m1`, expect missing Desk/Bedroom and wrong shared helpers.

- [ ] **Step 3: Iterate air_rooms and deduplicate exact tuples.** Use `air_limit_ids` for helper references with existing policy roles and defaults. Preserve the old single-group output order. A policy alone never adds a subject, endpoint mapping or permission. Do not combine conflicting policies or invent a unit conversion. Keep the shared fixture in sync with a whole-object equality assertion in `test_m1_air_policy_coverage`.

- [ ] **Step 4: Verify and commit.** Run `uv run pytest -q tests/test_assistant_bindings.py tests/test_ramka_ng.py tests/test_ramka_render.py`. Inspect any changed assistant artifact separately from Classic. Expect six policies and zero new grants.

```sh
git add components/ramka/templates/assistant-bindings.yaml.j2 tests/test_assistant_bindings.py tests/fixtures/ramka-air-bindings.json
git commit -m "Bind air assessment limits to each configured measurement"
```

### Task 7: Prove compatibility with the current Frame HA reader

**Files:** In `zerostorypoints/domosenso-frame-ha` create a local test probe `tests/test_m1_air_sources.py`. Read `custom_components/domosenso_frame/{assistant_data,assistant_projection,assistant_bindings}.py` and `tests/test_assistant_{data,projection,selection,bindings}.py`. Keep any product fix out of this compatibility run.

**Interfaces:** Consume both Task 6 fixture files at the same catalog SHA. Exercise the current reader, `project(endpoint, artifacts, permitted, language, state_get=None)`, `Runtime._air(endpoint)`, `Runtime._air_answer(subjects, capability)` and the public selection path. Produce a case table with source, status, unit, evidence and limitations.

- [ ] **Step 1: Pin inputs.** Obtain the separate workspace choice before creating the Bridge worktree. Follow its instructions. Start with `672b1eedb026448fc2fde1d70304fb57e1200377` and repeat on current main if different. In the catalog set `M1_DATA` to a new private directory outside both repositories and transfer its absolute path to the test session.

```sh
for name in ramka-air-sources ramka-air-bindings; do
  git show "HEAD:tests/fixtures/$name.json" > "$M1_DATA/$name.json" || exit 1
done
git rev-parse HEAD
shasum -a 256 "$M1_DATA"/*.json
```

- [ ] **Step 2: Add test_m1_authorized_channel.** Use the existing projection tests' import and state setup, a fixed UTC clock and verified current reports. First try only the real bindings. Then explicitly map the synthetic Desk source on a permitted test endpoint. For the selected readings answer verify the authorized subject and evidence linkage, including the existing source reference construction.

```python
assert answer["answerType"] == "air.v1"
fact, = answer["facts"]
assert (fact["subjectId"], fact["metric"], fact["value"], fact["status"]) == (
    desk["id"], "pm2_5", 33, "usable")
evidence, = answer["evidence"]
assert fact["evidenceRefs"] == [evidence["id"]]
assert evidence["sourceRef"] == str(uuid.uuid5(uuid.UUID(desk["id"]), "measurement-source"))
```

- [ ] **Step 3: Add test_m1_limited_answers.** Run the identical ID on two installations and endpoints (R2). Assert `first_ref != second_ref`. Revoke between discovery and response (R3), assert `not denied["facts"] and not denied["evidence"]` for the sole revoked channel. Check endpoint exclusion, no automatic replacement grant, and that hiding a tile leaves a separate authorized query intact. Missing, stale, restored, future-dated or invalid-unit data must not yield current conclusions. Missing, conflicting or inaccessible policy permits a valid readings query but no rating. A generated `roomId` equal to the subject ID proves no location. An ambiguous room query offers only permitted choices or abstains. No implicit selection transfer from NG.

- [ ] **Step 4: Run the compatibility probe.** Set `M1_DATA` in the environment. In the Bridge test environment run `python -m pytest -q tests/test_m1_air_sources.py tests/test_assistant_{data,projection,selection,bindings}.py`. Compare both assessment paths (explicit policy and resolved shared policy) for all seven values. Record differences by rule revision. A bounded response is acceptable for missing relationships. Failure on a verified, permitted explicit channel, a false attribution, or disclosed revoked evidence blocks M1.

- [ ] **Step 5: Record the disposition.** Keep the exact local probe, fixture hashes, SHAs and results with review evidence outside Git. Passing existing code needs no Bridge commit. On discrepancy save the smallest failing case, isolate projection, selection or final recheck, then scope a separately reviewed fix. Require a separate decision for new rights or a protocol change. Rerun this gate after any fix or fixture change.

### Task 8: Prove the signed-in flow, then restore the baseline

**Files:** Create `tests/m1_air_demo.py` (isolated runner), `tests/m1_air_browser.mjs` (signed-in checks invoked by the Python runner) and `tests/test_m1_air_demo.py` (guards). Reuse `tools/dev_home/runtime.py`, `tools/dev_home/checks.py`, `tools/dev_home/screenshots.mjs` and `tools/ramka_ng_browser_check.mjs`. Keep run output outside Git.

**Interfaces:** Test-only `uv run python tests/m1_air_demo.py --base <commit> --out <new-directory>`. Input is a known baseline plus the current candidate. Output `results.json` with `case, phase, revision, expected, observed, verdict, evidence` per row and sanitized screenshots. Use `pass | fail | blocked`. Exit nonzero for any required failure or blocked case.

- [ ] **Step 1: Define test_m1_guarded_demo and test_m1_restore.** Assert `candidate["dashboard"] == "ramka-ng-en"`, `restored["managed_hashes"] == baseline["managed_hashes"]` and `restored["local_hashes"] == baseline["local_hashes"]`. Simulate a missing marker, occupied directory, wrong container owner and non-loopback URL. Each must fail before writing. Run `uv run pytest -q tests/test_m1_air_demo.py`. Expect missing runner.

- [ ] **Step 2: Build the isolated runner.** Resolve the catalog `tools` directory relative to the runner file for imports. Use a test-only `Demo` subclass overriding `generate()` with a fresh name and private state directory. Export baseline component files with `git archive` into temporary input storage. Render and install from the chosen revision into the owned sandbox. Register generated `ramka-ng.en.yaml` and start dashboard in the test overlay, alongside Classic. The ordinary demo copies dashboards but does not register NG. Provision synthetic states and allow Recorder to observe distinct updates. Use an ordinary signed-in viewer. Keep setup credentials private. Capture registry field availability first, without depending on the new resolver. Implement the runner in two phases so `--baseline-only` works before the browser assertions exist.

- [ ] **Step 3: Capture the failing baseline.** Run the previous profile without station keys. Record active helper values, file hashes, unrelated automation state, a local sentinel, a Recorder sample, Classic entry and the wrong attribution. Use the existing [demo setup](../../LOCAL_DEVELOPMENT.md) with the runtime image below. The expected baseline discrepancy is a reproduction check. Run the command in Step 6 with `--baseline-only` and a separate fresh output directory. Verify that the saved baseline remains accessible after cleanup.

- [ ] **Step 4: Exercise the candidate in the same sandbox.** Check legacy, keyed, reversed and no-registry variants. In Chromium use 1180×820 and 820×1180, day and night, plus localized labels. Capture Window → Desk → 4 h → 24 h → Ambient → Air → Bedroom. Match selected label, live value, WebSocket request, returned entity and plotted value. Assert `desk.seriesEntity === "sensor.office_desk_pm" && desk.value === 33`. Include hidden, revoked, unavailable, no history and replacement cases (R3, R5). Run without Bridge. Ensure no overflow or inaccessible control. Retain only sanitized evidence.

- [ ] **Step 5: Record threshold behavior separately.** Replay the seven ppm values against the same effective 800/1200 limits. Tabulate NG display, Pocket, alarm, closed-window hint and the two Bridge assessments. Verify NG returns to raised at 1200, the strict high alarm clears, and the inclusive shared high band can remain high. Compare hint and any timing conditions to baseline separately. Preserve revision 1 behavior. A changed boundary or new alarm blocks acceptance.

- [ ] **Step 6: Restore, then verify.** Reapply saved old inputs and managed files, removing only candidate-managed additions. Restart and sign in again. Compare hashes, prior Recorder sample, unchanged helper values, Classic, unrelated automations and local sentinel. Preserve the same HA storage throughout. Shut down and remove only owned disposable resources even on failure. Keep the evidence directory. Run from the catalog root with `OUT` set to a fresh absolute output path.

```sh
npm ci --prefix website
(cd website && npx playwright install chromium)
docker pull homeassistant/home-assistant:2026.12.2
uv run pytest -q tests/test_m1_air_demo.py tests/test_dev_home.py
node tools/ramka_ng_browser_check.mjs --out "$OUT-layout"
uv run python tests/m1_air_demo.py --base 45538cc1c0a6b94c04ac119e2803b4cd231479aa --out "$OUT"
uv run tools/dev_home/ci.py
```

- [ ] **Step 7: Commit passing proof tools.** Expect no failed or blocked required cases. If main moved, repeat against the intended release baseline. Record any gap between baseline commit and released version. Repeat from the clean final candidate SHA for review.

```sh
git add tests/m1_air_demo.py tests/m1_air_browser.mjs tests/test_m1_air_demo.py
git commit -m "Verify air selection and managed rollback in isolated Home Assistant"
```

## Acceptance record

Attach a matrix keyed by the eight rows of the [design](../specs/2026-12-15-m1-air-sources-design.md#acceptance-matrix) to the local review evidence. Include exact revisions, test commands, omitted checks, fixture hashes and rollback proof. Run `uv run tools/website_changes.py --base origin/main`. Obtain an independent review of the final SHA in its own named worktree. Before a future PR, follow [screen staging](../../HOME_STAGING.md#screen-changes) for affected home views under separate instance authorization. Keep private results out of the catalog. An isolated pass establishes the candidate only. Neither deployment has been verified by this plan.
