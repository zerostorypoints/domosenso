# Local staging for your own home

Your home repository is an **instance** of DomoSenso. It owns your inputs, local additions and
component lock. The framework supplies shared components and tools. You choose when your home
adopts a version; merging a framework PR does not update your installation.

Ask Codex or Claude Code in your **home project**:

> Use stage-home-update to preview COMPONENT at VERSION (or PR URL) with my home inputs. Preserve
> my customizations, use separate worktrees, prepare local staging, and give me a browser link,
> the tested revisions and a few checks with expected results. Wait for my acceptance.

You inspect the result. The agent prepares and tests it. Approving a PR, accepting a home update
and approving a production deployment remain separate decisions.

## Set up once per home

Use a trusted framework checkout containing these tools and a private home repository created
with the normal home onboarding workflow (the framework's `onboard-home` skill). Set up Git, uv
and Python 3.11.4 or newer. Run `uv sync --frozen` in the framework checkout. For staging, also set up
Docker Desktop on macOS or Docker on Linux and pull `homeassistant/home-assistant:2026.12.2` before
starting the isolated runtime. On Windows, use a Linux environment with Git symlink support and
Docker.

Create a named linked worktree for the task in **each** repository you work on. For an existing
home, a setup example is `git worktree add -b codex/stage-update ../home-stage HEAD`, executed
from that home's checkout. Verify its intended base and pending changes first. Worktree creation
does not copy uncommitted files or ignored credentials. Keep the home outside the framework tree.

Set these shell variables to the actual absolute worktree paths:

```sh
CATALOG_WT=/absolute/path/to/framework-worktree
HOME_WT=/absolute/path/to/home-worktree
uv run --project "$CATALOG_WT" "$CATALOG_WT/tools/install-home-workflow.py" --home "$HOME_WT"
```

This installs `check-home-upgrades`, `stage-home-update`, this guide, and discovery links for
Codex and Claude, plus `.ai/home-workflow.json` with content hashes. Review and commit those files
in the home. Existing AGENTS/CLAUDE, hooks and settings remain home-owned. Reference both skills
in the home's AGENTS.md and retain its CLAUDE import. The starter template names both.
Review client trust normally; filesystem installation does not prove a client's hook activation.

Repeat the same installer with a newer trusted framework checkout to update the workflow. It
refuses customized files or conflicting links before writing anything; reconcile those changes
explicitly. It does not silently replace a home's own playbook. Its installed hashes identify
content; record the framework commit used for each task as well.

Ensure `.gitignore` includes `.domosenso/` and none of that runtime directory is tracked. It holds
private credentials, configuration and evidence. Never copy it into the framework or a public PR.
The installer copies shared guidance. Home-specific settings and staging scripts stay in the home.

## Check what can be upgraded

In the home project, ask “Use check-home-upgrades to review the released updates for this home.
Explain what would change here and what needs staging.” The audit needs Git access to the home and
catalog sources. Docker and a staging runtime are needed only when previewing an update.

The [audit skill](../.ai/skills/check-home-upgrades/SKILL.md) compares the canonical home lock,
dated deployment evidence and current catalog tags. An active worktree, the integration branch
and the running home can differ. The report identifies which versions each source establishes,
what is optional, what needs migration or a newer CLI, and what could not be confirmed. It reads
the home without changing its checkout or runtime. If a prior rollout is missing from the
integration branch, reconcile that baseline before using it to plan a candidate.

| Request | Workflow |
|---|---|
| Review available upgrades and their impact on this home | `check-home-upgrades` |
| Try a selected component release with private inputs | `stage-home-update` using the audited baseline and exact tag |
| Install a component the home does not have | `add-component` in the framework |
| Review a framework PR with fictional inputs | `preview-pr` in the framework |
| Adopt a staged release on production | Follow the home's deployment and approval rules with a fresh plan |

The audit is complete once the owner has the report. Selecting a candidate starts a separate
staging task. Reviewing a candidate or accepting staging does not approve a production deploy.

## Start and inspect

```sh
uv run --project "$CATALOG_WT" "$CATALOG_WT/tools/home-staging.py" --home "$HOME_WT" up --name review
uv run --project "$CATALOG_WT" "$CATALOG_WT/tools/home-staging.py" --home "$HOME_WT" status --name review
uv run --project "$CATALOG_WT" "$CATALOG_WT/tools/home-staging.py" --home "$HOME_WT" target --name review
```

`up` prints the loopback URL, login-file path, target name and private target-fragment path.
Containers, networks and data are unique to the canonical home worktree path plus `--name`.
Two homes/worktrees can both use `review`; ports are allocated independently. `--port NUMBER`
requests a specific free port; an occupied port fails without stopping its owner.

The generated fragment contains only `targets: {staging-review: ...}`. Have the agent add that
single entry to the home worktree's `domosenso.yaml`, preserving every other field and target.
Do not replace the whole declaration with the fragment. Before reusing an existing target name,
compare its container, config, URL and token path to this runtime. Temporary target entries and
absolute worktree catalog paths should be restored before permanent home commits; the runtime
metadata stays private for resuming the preview.

The HA container runs on an internal Docker network with its generated config as its only mount.
A read-only, fixed-destination relay exposes its UI on loopback. No production token, config,
`.storage`, database or state mirror is imported. Dependencies/images are prepared separately;
runtime LAN/internet access remains blocked. This is **an empty staging HA**, not a claim that
all your integrations or components are simulated.

The installer and runtime reject primary checkouts and detached/main branches. They do not grant
agent permissions or install client-wide enforcement. Existing home staging containers are left
alone. Status checks ownership/isolation; do not override a failure or bypass the tool with
unreviewed Docker changes.

## Deployment scope

Codex and Claude Code first identify the running client, the HA it connects to and which
artifacts will change. For each affected HA, run `domosenso deploy <target> --plan --json`
with the intended options. Read the full plan and `data[].plan.deployment` (SPEC-092).
Report the class, reasons, actual delivery method, recovery point and checks before requesting
approval. A source diff or `restart: no` alone cannot establish scope.

| Scope | Decision |
| --- | --- |
| NONE | No writes. Skip application of this plan. |
| UI | Only catalog-managed frontend assets, managed dashboard YAML or verified local resource updates. Use the supported file deploy with its changed-file and resource backup. Verify HA health, refresh the client and check the new content and an affected interaction. |
| CONFIG | Backend YAML, including generated packages and configuration, or a record-only update. Keep normal backup, configuration checks, planned restart and verification. |
| SYSTEM | Review the reasons and resolve uncertainties before choosing a procedure. Includes removals, home-owned frontend changes, unknown changes, development renders and incomplete target checks. Never use the UI shortcut. |
| APP (separate) | For a client-only change use the distribution channel's update and recovery procedure. Check the installed build, sign-in, backend identity, rendering and reconnect. No HA plan, HA restart or full HA backup for the app alone. |

A `target_drift` reason means a previously recorded file in the current plan no longer
matches the deployed digest or the evidence is incomplete. Preserve and reconcile edits
before proceeding. Recheck the assessment as well as the hash. The confirmation hash can
stay the same when target contents change.

Removing an orphan outside `www/` and `dashboards/` triggers a restart even when the
plan shows `restart: no`. Check the explicit removal list before approval.

For mixed HA changes the highest scope wins. For an app plus HA update report both
decisions. If a CLI lacks this field, the plan fails, or a reason is unclear, stop and
inspect the underlying changes. Keep all existing permission, snapshot, backup and
verification requirements. A plan class describes payload only. Verify the transport
separately. **Any configuration restore is SYSTEM**, including an overlay without the
database. Keep the required fresh recovery copy or defer until a supported file update
exists. Never infer support from the class. After failure stop, use the approved recovery
procedure for the affected layer and verify again.

A Play or locally distributed Pilot can connect to same-device HA or any compatible HA
on the LAN. Identify the actual endpoint without logging credentials. Keep authentication,
connection selection, rendering and controls in their runtime owners. No operator CLI,
agent, ADB, special server, deployment privilege or discovery service may become a runtime
requirement. Never assume that an app downgrade is available or clear app data to recover.

### Acceptance and recovery

Use one private record per affected **client and HA pair**. An HA update can affect several
clients. For a combined change, verify one layer before moving to the next when compatible.
This checklist grants no permission to deploy, operate equipment or recover a live system.

**Before the change.** Name the operator and recovery owner. Confirm the selected HA against
a known installation identifier or distinct read-only marker in the active session. Record
a private alias, HA version, dashboard version or visible change, client build and channel
where applicable, and the expected result. Establish a working baseline and check the
recovery path below. Stop on a mismatch or missing evidence. Replan if the target changes.

For a CLI-managed HA change, save `domosenso snapshot <target> --out <baseline>` privately
before delivery. This comparison baseline cannot restore files. Keep the plan hash and
subsequent deploy ID. After delivery run `domosenso verify <target> --baseline <baseline>`
and follow the home's delayed checks. For other HA transports use their equivalent checks.
Require a running HA outside recovery mode and investigate regressions before continuing.
For APP alone, check the existing HA connection through the client.

**Check each affected route.** Confirm authenticated access with the intended permissions.
Refresh the dashboard normally, check the expected version or changed content on the actual
screen, then open and close a read-only detail. Reopen the client and confirm it reconnects
to the same HA and shows current data. A healthy server, a downloaded bundle or a cached
screen alone cannot pass.

| Route | Additional evidence |
| --- | --- |
| HA web | Use the intended browser and profile. Recheck the selected dashboard and version after reload. |
| Pilot with same-device HA | Check the installed build, the local HA identity and the rendered WebView after reopening. A switch to another reachable HA fails this check. |
| Pilot with LAN HA | Check the installed build and the chosen remote HA identity after reconnect. A local server or another discovered HA must not stand in for it. |

Record the time, expected and observed results, evidence reference, owner and next step.
Mark **PASS** only for a fully observed match, **FAIL** for a mismatch or failed check,
and **UNVERIFIED** for missing observations. Keep untested routes explicit. Stop progression
on any affected route without PASS. Never copy tokens, raw URLs or household evidence into
a public issue. If the HA identity is wrong or uncertain, stop all writes, including rollback,
until the operator has identified the affected target and checked what actually changed.

**Recover only the affected layer.** Preserve evidence, check for automatic recovery and
confirm authorisation before any write. If the required recovery option is unavailable,
hold the rollout and escalate to the named owner.

Before manual CLI rollback, compare affected files and the **entire Lovelace resource list**
with the expected post-deploy state. Even a file-only rollback can revert an unrelated
resource edit. If anything changed or the evidence is incomplete, stop. Preserve the current
state and reconcile intervening changes with the owner before proceeding.

| Actual delivery | Recovery owner and action |
| --- | --- |
| CLI file and resource deploy | HA operator checks the deploy ID, target and backup. If already restored, verify it. Otherwise use `domosenso rollback <target> <deploy_id>` for the eligible latest or interrupted deploy. Stop if a later deploy intervened. |
| Configuration replacement or restore | HA operator uses the platform's protected recovery procedure and verified matching backup. Check database scope and potential data loss with the owner first. If selective delivery is unavailable, defer or obtain separate approval for SYSTEM with a fresh recovery copy. |
| Locally signed Pilot | App maintainer checks the installed build after failure. If unchanged, reopen and verify it. Otherwise use a supported, signature-compatible recovery build that preserves data. If unavailable, hold for a corrective build. |
| Google Play Pilot | Release owner checks the installed version and pauses further distribution where available and authorised. A pause leaves existing installations in place. Use a supported corrective release for affected clients. |

Never assume an older build can be installed. Do not uninstall, clear application data or
restore HA to fix an app-only failure. After recovery repeat the HA and client checks for the
recovered version. Record that outcome separately from the original failure.

**Walkthroughs for changes to this procedure.** Use fictional observations without a live device.

- `test_acceptance_matrix` — HA reports running. Web shows the intended version and passes
  the interaction and reconnect checks. Local Pilot still shows the previous version after
  refresh. LAN Pilot was not observed. Expect PASS, FAIL and UNVERIFIED respectively. Hold.
- `test_recovery_matrix` — A different HA answers after reconnect. Stop before rollback.
  With the correct HA but no selective transport, defer or review SYSTEM. For a failed signed
  update with no usable prior build, check the installed version and hold for a supported fix
  if needed. For a broken Play update, route to the release owner. For an automatically
  restored file deploy, verify the restored version without issuing a second rollback.
  If someone edited another resource since a file-only deploy, stop and reconcile first.

## Preview the actual update

The agent follows [the shared playbook](../.ai/skills/stage-home-update/SKILL.md): preserve local
changes, establish a baseline, render/update the chosen candidate, inspect the deployment plan,
apply to `staging-review`, inspect logs and the real dashboard, and compare before/after evidence.
The existing CLI is used with the explicit home:

```sh
uv run --project "$CATALOG_WT" domosenso --home "$HOME_WT" deploy staging-review --plan
# After inspecting the plan and confirming this owned target:
uv run --project "$CATALOG_WT" domosenso --home "$HOME_WT" deploy staging-review --apply
```

`up` never deploys that configuration automatically. Review new integrations, shell commands,
services and fixtures first. Homes needing hardware/cloud integrations or additional services
must provide a suitable private test adapter and document its limits. Missing services/states,
blocked downloads, calendars and physical screen commands are **not** successful acceptance.
Do not copy production secrets/storage or open networking just to get green checks.

### Gaps an empty staging shows first

The first baseline `check_config` on a blank instance usually fails on things the deploy never
carries, not on the update. Seen on a real home, in this order:

- **UI files** (`automations.yaml`, `scripts.yaml`, `scenes.yaml`) listed as `unmanaged_on_target`
  but included by `configuration.yaml`: create empty ones (`[]`, `[]`, `{}`) in the staging config.
- **Directories the config names** (a photo folder under `www/`, an allowlisted path): create
  them empty.
- **Custom integrations** (`config/custom_components/`, installed by hand on production): copy the
  exact version production runs, from its pinned source, or the config check reports the
  integration as missing.

Record each fixture in the handoff; reapply after `reset`. A dashboard whose mode starts `off`
renders black until an `input_select` is set. A compare against an `equivalence.yaml` written for
production prints stale-explanation warnings; read them, do not add exemptions for staging.

`uv --project` selects CLI code. Tagged components come from the home's `catalog:` setting;
record their tag commit separately. `render --catalog-dev` selects a framework working tree,
stamps a development preview and replaces a file that differs from the lock when it is this
component's own earlier dev output (its sha256 is the one the inventory recorded) or carries its dirty
stamp: preserve/reconcile all customizations before running it. Released adoption uses an explicit version and is tested again.
`deploy production` refuses development-rendered files (`dev-render` plan lines); a maintainer can
put them on a production target for a look with `--apply --allow-dirty --confirm <hash>` of the plan
read (SPEC-019 A), and the next plan warns until a clean deploy replaces them.
A development render leaves the lock alone and records what it wrote in `.domosenso/dev-render.json`
(SPEC-019 B): per component its files with their sha256 and its resource URLs. `deploy`, on every
target, carries that entry in place of the lock's managed files (all `dev-render` lines), so a
component the lock does not have yet and a new card version directory arrive complete, the resources
move (`resource update … from …`) and the locked version's files are removed through the record. A
file edited after the render fails the plan with `dev render changed: <path>: render again`. A
render, `add` or `update` from the tag replaces the dev render's own files without `--force` and
removes the component's entry; a file edited after the dev render is still refused (`hand-edited`).
`status` lists the dev render's files as `managed-dev`; a dev render reports `stale` for a file the
previous one wrote and this one does not (the dev tree's version moved): nothing tracks it then. Read the plan before applying:
it must list the whole candidate.
Use the fictional framework preview, then test the released version in home staging. Do not
hand-edit the lock to pretend that an unreleased candidate is a release. Neither rendering nor
a preview authorizes production.

## Screen changes

The cards' node tests run in happy-dom, which computes no layout: they prove logic and markup, never
stacking, overlap, size or clipping. A card change that affects what is drawn (position, z-index, an
overlay, a body-level layer, size) is looked at in a real browser before its pull request:

1. Render the working tree into a home's staging (`domosenso render <id> --catalog-dev <catalog>`,
   skill `render-and-stage`) and take the home's staging screenshots.
2. Put the screen in every state the change affects (an overlay up, a timer running or ringing, a
   warning on), not only the default page. A state the staging cannot produce gets a scene or stub in
   the repository that owns the staging, on a branch with the change, not a scratch script.
3. Check every layer on the same screen, not only the changed one, and report every overlap found.
4. The pull request's Verification lists the screenshots, or names what was not checked.
5. A device is for what a browser cannot show (Frame's native side, sound, screen sleep), after
   staging, never instead of it.

Ramka 0.39.0 set this rule: its timer pill and alarm drew under the HiFiSync music view (z-index 5
under 9800), passed every node test, and were found on a tablet after release; the fix took a second
release (0.39.1).

The notices hub (SPEC-077) has no card, so it has no scenes; its evidence is
`tools/notices-hub-check.py`, which drives it in a running Home Assistant. A surface that draws notices
starts its scenes with the first producer and the first view that shows them.

Ramka NG's notice centre (SPEC-078) has its scenes in the catalog's browser check
(`node tools/ramka_ng_browser_check.mjs --out <dir> --only centre,header-hub,warnings-sheet,ambient-hub`),
each at 1100x680 and 820x1180 with a fictional hub:

- `centre-hub-{night,day}`, `centre-hub-pl-night`, `centre-legacy-{night,day}`: the centre open in hub
  mode (three active notices from three components, one with a long title, one stale and naming its
  reason; one quiet; one hidden), in Polish, and in legacy mode;
- `centre-hub-pressed`: a line right after a tap on Later, its buttons disabled;
- `warnings-sheet-hub`: the weather notice tapped, the `warnings` sheet with the wind and two warnings;
- `header-hub-{one,many,bell}`: the pill with one and with several notices, the bell with only a hidden
  one; `ambient-hub-many`: Ambient with several notices and no bell.

On the top layer (an open sheet, else the header) every case fails a text cut off without its ellipsis,
a sheet scrolling sideways, a button under the touch size (`--h-ctl`) or covered by another layer, and
two parts of a row overlapping. The overlap test compares the children of a line (chip, texts,
buttons) and of the header's right side; part titles and whole lines are covered only by the cover and
spill tests. At 1100x680 the centre is taller than the screen and must show its scroll cue (a bottom
fade, `.card.more`); in portrait it fits and must not. The screenshots are not committed: open each
one after the run.

The classic Ramka's notice layers (SPEC-083) have their cases in the same runner, on their own page
(`components/ramka/cards/testing/notices-harness.html`: the real `notices-card`, `timer-status-card`,
`weather-banner-card` and `weather-warnings-card` over a fictional hub and a weather warning; in the
ambient states the ambient top zone is on, as `corner-taps-card` sets it), each at
1100x720 and 1280x800 (`node tools/ramka_ng_browser_check.mjs --out <dir> --only classic`):

- `classic-none`, `classic-one`, `classic-many`: no notice, the pill (in the zone's right half, the page's
  title stand-in in its left half, outlined in its severity colour) with one and with two;
- `classic-button-none`: the controls' button, grey, compact;
- `classic-centre`, `classic-centre-hidden`, `classic-centre-pl`, `classic-centre-long`: the centre with
  its parts, with two hidden lines and Show again, in Polish, and with more lines than the screen holds
  over the weather button; `classic-centre-long-end` the same scrolled to the list's end (the others'
  screenshots are at rest, what a person sees first);
- `classic-banner`, `classic-banner-music`: the notice banner, and with a long title over the music view;
  the banner covers the zone and the title in it, by design (full width at the top);
- `classic-alarm`: the full screen raised over an open centre and the tap shield;
- `classic-alarm-timer`: the full screen with a long title over the ringing timer;
- `classic-alarm-acked`: once acknowledged, the notice banner under the timer's alarm;
- `classic-alarm-outage`: the full screen kept through a hub outage over the music view, saying the data
  is out of date, without Show;
- `classic-beside`, `classic-beside-banner`, `classic-beside-controls`: without the hub's weather
  notices, the weather banner in the zone's left half (4 px down, 40 px high; the title and the banner in
  one row are checked by the zone cases with the real `corner-taps-card`)
  beside the pill, under the notice banner, the weather button beside the notices button (compact, as in
  every state);
- `classic-legacy`: no hub, the weather banner in the zone, no notice layer.

Each case fails when the hub's strings or a notices layer are missing; an element its state names is not
the topmost at its point (`document.elementFromPoint`, followed into shadow roots), each pair of layers
that can meet hit-tested at a point both cover; an element that must be hidden shows or is missing; a
weather card shows where the hub's strings cover weather; two places that must stand apart overlap; the
pill covers the page's title stand-in (hit-tested at its centre) or shows on the controls; the notice
banner does not cover that title; in `classic-beside`, with both texts set to their longest for the
check (the screenshot keeps the scene's own), the pill and the weather banner overlap or stand less than
16 px apart, or the pill does not end 16 px from the right edge; the weather banner is not 4 px down and
40 px high in the zone or does not hold its left half; in `classic-beside-banner` the weather banner shows
under the notice banner; the pill's face or the notice banner is not opaque (the page's title stand-in, and in the music states the music
view's logo, sit under them); the notices button is not 44 px wide; the centre is not opaque, a line of
it rests in the bottom 72 px at rest or once scrolled to its end, its Close is not topmost at rest and
at the end, or its scroll cue is shown at the end or missing at rest while the list scrolls; a body layer is
off its z-index; a visible text is cut off (sideways without an ellipsis, at the bottom, or past the
screen's edge); a visible button is under 44 px high; or the page logged an error.

The page has stand-ins, and the scenes prove nothing about what they replace:

- `ha-icon` is a ring of `--mdc-icon-size`: the icons take their space, not Home Assistant's glyphs;
- the timer's WebSocket call is a fake snapshot (the Kitchen timer ringing, or none): not Frame's
  integration, its claims or its sound;
- the tap shield, the HiFiSync music view and the pause corner are plain divs at their z-index
  (`LAYERS`): not `corner-taps-card`'s gestures or HiFiSync's own view and tabs;
- the page is a block with a title and a clock, not the Ramka's pages and Home Assistant's dashboard,
  and its fonts are the browser's; the page's clock (`Date`) is pinned to one moment, so times repeat;
- in the centre states without the weather button (all but `centre-long`), the point checked for "the
  centre over the weather button" is where that button would stand, not a measured button.

They stand in for neither the staging scenes of a real home nor the device checks of sound and wake.

The classic Ramka's ambient top zone (SPEC-083, "The ambient top zone") has cases `zone-<page>-<kind>` on
a third page, `components/ramka/cards/testing/zone-pages-harness.html`, at the same two sizes
(`--only zone`): a stand-in for Home Assistant's sections view with the dashboard's gestures section (the
real `weather-banner-card`, `notices-card` and `corner-taps-card` with `zone`) and each ambient screen's
sections at their template heights, the real `clock-weather-card` (Climate, with `zone_title`, and the
music page's clock), `rooms-card` (seven rooms in five columns), `air-card`, `plants-card`,
`status-card`, `photo-frame-card`, `now-playing-card` (with the source row when a notice shows) and the
HiFiSync view over the music page (`music`); pages `climate`, `air`, `plants`, `status`,
`photos`, `now-playing`, `music` with no notice (`none`), one (`one`) and the longest (`long`); `climate`
and `plants` without the hub (`legacy`), `air` and `plants` with the legacy weather banner and the longest
title (`weather`), `air` and `plants` with Home Assistant's header (56 px) and a docked sidebar (256 px)
stand-ins, the weather banner beside the longest pill (`header`), the same with a notice banner up
(`air-header-banner`), the HiFiSync view with the weather banner (`music-weather`) and with the header (`music-header`),
`calendar` and `controls`, and `climate` and `plants` with a gestures card without `zone` (`off`). Each
scene loads with no notice, measures the page's boxes, lets the notice arrive and measures again. A case
fails when `--ramka-zone-h` or the view's `data-ramka-zone` is on where the zone must not be or off where
it must; a page box lies in the zone, passes the bottom or moved with the notice; the document is
taller than the screen; the page does not start at 56 px (32 px without the zone, as before) or does
not end 8 px above the bottom; the zone's title is wrong for the page or outside the left half; the
clock's own date line still shows; the pill's face is not 40 px high, 4 px down, 16 px from the right
edge in the right half, its touch target is not 48 px, or the longest is not at its max width; the title
and the pill meet; the weather banner is not 40 px high 4 px down in the left half, meets the title, or the
title is gone; an element of a card with its own text, an icon or a control (through shadow roots; imagery
excepted, the photo's caption included) lies in the zone; on `now-playing` a part of the playing track lies
outside its card, over another or is cut off, its last row ends less than the card's side padding above
its bottom, or its art is not centred in the card's height; with `weather` the banner keeps less than 150 px of its text; on `climate` (landscape, 1100 px
and wider) the rooms' smallest text is below 12 px; on `music` the HiFiSync page name is not right after
the product name in the left half or moves when the pill goes, its group's centre is more than 2 px off the
zone's centre line, the pill's or the weather banner's, or the weather banner lies on the logo, the
name or the page name; under a notice banner the title or the weather banner shows; or a HiFiSync header
label lies under the pill. With the
header and the sidebar the zone's box is the view's: below and beside them. The figures go into `<meta name="ramka-zone">`.
`zone-resize-{climate,air,plants,music}-{shrink,grow}` turn the viewport with the longest pill up,
1280x800 to 800x1280 and back, in one Chrome driven over the DevTools protocol (a `--dump-dom` run renders
no frames, so no ResizeObserver runs there), and check both sizes. Each DevTools step times out, each case
has a deadline, and the runner kills its Chrome (profile `ramka-ng-cdp-*`) when a case ends and when it
exits or is interrupted. Stand-ins: the sections view (its classes and padding, not Home Assistant's
own), `ha-icon` and `ha-card` as above, blocks for the charts, the mains, the agenda and the
tiles, the forecast subscription (four fixed days), a catalog icon as the album art and the photo, a
one-photo index (`cards/testing/zone-photos-index.json`), the HiFiSync drawing (an empty box) and its
medallion (a ring). The
stand-in view does not prove Home Assistant's own layout or the switch's timing; the staging scenes do.

In a home's staging, before the pull request, one scene per ambient screen (Climate, Air, Plants,
Photos, Status, the music player, the HiFiSync view) without a notice and with one (and a long one), at
1100x720 and 1280x800: nothing of the page in the top 48 px, the title (the date, the room, "Plants ·
…") in the left half and the pill in the right half, the page's cards in the same place in both scenes,
the bottom card ending 8 px above the screen's edge and nothing scrolling. Then the calendar and the
controls, as before, and one mode switch from the controls to an ambient screen, watched for a frame
with the old layout.

## Stop or remove this preview

```sh
uv run --project "$CATALOG_WT" "$CATALOG_WT/tools/home-staging.py" --home "$HOME_WT" down --name review
# Only when its generated data is no longer needed:
uv run --project "$CATALOG_WT" "$CATALOG_WT/tools/home-staging.py" --home "$HOME_WT" reset --name review --confirm review
```

`down` preserves config/authentication for the next `up`; resume does not overwrite deployed
configuration. `reset` removes only the owned instance and its generated data after the matching
confirmation. Keep an interactive preview running while its human review is pending.

For framework-only acceptance with fictional inputs and built-in scenes, use
the framework's `preview-pr` skill and `docs/STAGING_QUICKSTART.md`.

### NG Ambient passes (SPEC-091)

Run `node tools/ramka_ng_browser_check.mjs --out "$SHOTS" --only ambient-c,settings`
with a fresh local output directory. The fictional scenes exercise the short
Home with both machine shortcuts and a timer, Status, an album break,
the final plant group and an empty album. Inspect the caption, timer, event,
labels and touch targets in the images. These fixtures reuse one demo image.
They verify placement. The batch tests use distinct paths to verify selection.

For each installation use an isolated staging profile and record its original
settings. Check a fresh screen and one with the NG seed already set. Toggle
the photo preference on one screen, restart and verify the other screen kept
its selection. Try Overview, Climate, Air, Status, Plants, Photos and Plan
with eleven plants, 10 s per plant group and 10 s per picture. Check the
140 s separate pass, then the 170 s interleaved pass. Pause during the last
plant group, resume and verify the remainder. Verify that Home shows the
next event without a Calendar stop. Open both machine details, change
visibility and check that no claim or device action occurs on entry.
Use a second client to verify the shared series still follows its own clock.
Restore the former settings, confirm manual Photos and Classic, and keep
installation screenshots outside the catalog.
