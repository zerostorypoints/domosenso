# Choosing checks for a change

From a named task worktree, fetch the comparison branch and install the project's locked
dependencies as described in [local development](LOCAL_DEVELOPMENT.md). Use the same procedure
with Codex, Claude Code or a terminal.

## When to run each check

| When | Command | What runs |
| --- | --- | --- |
| while editing | one test file, `-k` or `--only` | what you change |
| before a commit | `python3 tools/ci_scope.py --commit` | the tests of the changed parts |
| before opening or updating a PR | `python3 tools/ci_scope.py` | the same against `origin/main`, the tests of other parts that name them, release preflight, website export |
| on the PR | GitHub Actions | the full set for the scope below, once |
| every night, by hand, before a tag without CI evidence | `tools/check-all.sh`, Actions | everything |

```sh
git fetch origin main --tags
python3 tools/ci_scope.py --plan      # the CI scope and, below it, the local tests
python3 tools/ci_scope.py
```

`--commit` compares the staged, unstaged and untracked files with HEAD. Tests run on disk, so keep the index and
the working files in sync. The branch command compares the whole branch with `origin/main`; run it on the final
clean revision, after independent review. Fetch tags without force; investigate conflicts and leave published
tags intact. Record the revision, base, scope, results and omissions. Reuse a successful run only with the same
revision, base, scope and environment. Never narrow a failed check to obtain a pass.

Neither command starts a container, a browser or a build of the website. Run what the change depends on by
name: `tools/ha-check.sh <id>` after a change to a package, `node tools/ramka_ng_browser_check.mjs --out <dir>
--only <case>` after a change to a screen. If the base cannot be refreshed, the PR targets another branch or a CI
failure has to be reproduced, `python3 tools/ci_scope.py --full` runs the website and the catalog locally. Keep
[screen acceptance](HOME_STAGING.md#screen-changes) and the [demo decision](LOCAL_DEVELOPMENT.md) separate.

## How the local tests are chosen

`tools/affected_tests.py` reads the choice from the sources; there is no list to maintain.

- A Python test belongs to a tool it imports, directly or through other tools, and to a file it names.
- It belongs to a component when its name starts with the component's or it names that component's files most.
  Before a PR every other test that names the component is added.
- A card test belongs to every file it reaches through imports, and to its component's templates, themes and
  translations.
- The tests of the whole catalog (content, privacy, indexes, categories, notices, installation), the documentation
  and the agent files always run; website and Markdown files add their own.
- `pyproject.toml`, the lock files, `package.json`, `schemas/`, `tests/conftest.py`, and any file no test can be
  tied to, run all fast checks (`tools/check-all.sh --local`).

On the 264 commits of three weeks that changed a test together with other files, the choice before a commit
left out such a test in 10 and the choice before a PR in 2. CI is what covers those.

An unreadable Git comparison falls back to the full set. A local check never provides release evidence.

## One heavy run at a time

Sessions work side by side on one machine. The full pytest run, `tools/check-all.sh` and more than 100 browser
cases take a lock in the clone's Git directory (`tools/queue_run.py`) and print `queue: waiting for <who>` until it is
free. The system releases it when the process ends; after 30 minutes the run starts anyway. Chosen test files
and a few cases never wait. CI does not queue. `python3 tools/queue_run.py -- <command>` queues any other command.

## Reviewed branch and GitHub Actions

| Scope | Paths | Checks |
| --- | --- | --- |
| docs | CONTRIBUTING.md, component README and UPGRADE files, Markdown under docs/, design HTML and images under docs/design/ | Agent files, docs, catalog content including privacy, selection, Ramka dashboard documentation and release preflight tests, strict catalog and website export |
| agents | AGENTS.md, CLAUDE.md, skill instructions, their discovery links and tests/test_agents_check.py | Content and selection checks, agent workspace, strict catalog and export |
| website | Files under website/ or root README.md | Content checks plus website, IndexNow and publication tests. The website workflow runs lint, types, tests, build and browser checks. |
| version | Only a supported component's version line and optional README/UPGRADE | All checks in `tools/check-all.sh --local` |
| ramka-air | Only NG Air pages, their dedicated widgets and tests, optionally with the same notes and version bump | All `--local` checks plus Chrome for the Air headers, dashboard home, near and far views with visible CO₂ readings, and short Ambient views (currently 20 of 220 cases) |
| ramka-ng | NG card changes and their dedicated companions below | Ramka and browser-runner Node tests, targeted Python tests, strict catalog, export, NG Chrome, home staging, Ramka startup and HA configurations |
| ramka-ng-ha | Same with the HA package or additive NG screen helpers | Same plus the notices hub scenario, which exercises the Ramka producer |
| ramka-ng-runner | NG cards with changes to the shared browser runner or its tests | NG package checks plus every Chrome case, including Classic and zone resize |
| plants, lights, ramka | One component's templates, cards, themes or translations, optionally with its README, upgrade notes and render test or version bump | All Python and Node tests, strict catalog, exports, staging, Recorder, Ramka configuration and the scenarios below |
| full | Any other change, including structural manifest changes, shared tools, workflows, schemas, mixed scopes and unknown impact | All catalog checks plus the website workflow in CI |

Only lights, plants and ramka qualify for version detection. Each Git delta must increase only
one top-level `version: X.Y.Z` line in an existing regular manifest. Other source edits keep
their own coverage. Changes to shared Ramka widgets or templates expand Air to Ramka.
NG card changes can travel with the NG app template, NG-only translations, Ramka tests, settings golden files,
the NG browser runner and its tests, Markdown specs, implementation plans and HOME_STAGING.md.
Runner-only edits still select full. Shared translations keep general Ramka or full coverage. The manifest exception accepts only new stable per-screen NG
helpers in the existing literal entity list, with optional note edits and a version increase.
A removal, changed option, other contract change or uncertain delta keeps the full suite.
Preflight still enforces version and upgrade notes. NG Python coverage includes render,
assistant bindings, catalog, documentation, release preflight and scheduler tests.
The allowlist and Chrome case prefixes live in `tools/ci_scope.py`. For these NG scopes,
Chrome always covers Ambient, Air, headers, notices, warnings and settings. Classic and zone cases
also run for runner changes, broader Ramka and full runs. Cross-check the actual impact before relying on the
selection. Keep private screen staging and run full if the change affects additional consumers.

Component selection keeps the Ramka configuration variants for consumers. Plants also checks
hydroculture and the notices hub. Lights keeps the long presence test and real time windows. Ramka keeps the full
browser matrix, startup, notices hub and plant configuration. Other components use the full suite.
The website job always verifies the export against remote tags. Locally, changes with website files
or the root README (its installation commands must match the site) run lint, types and unit tests; run
`npm ci --prefix website` once. The build and its browser tests are CI's, or `--full`'s: install Chromium first with
`(cd website && npx playwright install chromium)`.

Report the scope, failures, omitted checks and any extra verification. A scoped success is partial
evidence. To check the entire catalog or investigate multiple failures, run `tools/check-all.sh`
without scheduler overrides. The selected run stops at a failed sequential prerequisite. Once
the parallel runtime checks start, they finish together and report elapsed seconds individually.
A successful `tools/check-all.sh --local` omits the browser and container checks.
Locally, browser and container scenarios share the `CHECK_JOBS` limit (a positive integer, default four).
Actions requires Chrome for full and Ramka runs, including the release fallback.

## Comparison and release

The local branch selector uses the common ancestor with origin/main, the index, tracked edits and
untracked files. A rename counts both paths. GitHub checks the actual checkout against the PR
base SHA, merge group base SHA or push's previous SHA. Empty or unreadable comparisons, manual
dispatches and nightly runs at 02:17 UTC select full verification. Only older runs of the same
workflow for the same PR are cancelled.

Actions runs three jobs on separate runners: `catalog` (pytest, card tests, `catalog_check`), `containers` (every
scenario on a real Home Assistant or ESPHome) and `browser`. The longest scenario waits ten minutes for Home
Assistant's own timers, so it starts at once instead of after the fast checks, and Chrome stays independent of
container load. Each job selects its scope from the same event. The browser job runs the full matrix
for full and general Ramka checks, all cases for runner edits, NG cases for other NG scopes, the Air subset for `ramka-air`, and reports when Chrome is unnecessary.
After it the phone check (`tools/ramka_ng_phone_check.mjs`, SPEC-108) opens the pages of Ramka NG at phone sizes, for `ramka-air` only the page Air.
The required `framework` job fails unless all three succeed for the same nonempty scope and Git tree.
No part alone provides release evidence.

The browser check reads only the files its pages may load (`SERVED` in `tools/ramka_ng_browser_check.mjs`; a page
that asks for another one fails the run). When a full scope changes none of them, nor the check itself, and one of
the last ten commits of main with the same files has complete evidence, its browser result stands and the job
says from which commit. Without such evidence the browser runs, and also when
any of these commits has a failed or unfinished browser job. Nightly and manual runs always check afresh.

On a push to main that would repeat a full run, the jobs consult the release verifier.
A successful app-bound framework, website and full-catalog result for the same tree permits
`verified-push`. It issues no new proof. Missing evidence runs the selected checks. Disagreement
fails the required job. Release verifies evidence independently and falls back to full checks
for an abbreviated PR. Manual and nightly runs always perform fresh checks.

The required jobs stay named `framework` and `website` even on a short run. A full framework
success also records `full-catalog-<git-tree-id>`. Only this combination can replace the local
catalog check when tagging. A documentation merge with a pending release cannot substitute
a short check for full evidence. See [release and handoff](TEAM_WORKFLOW.md#local-checks-and-release-evidence).
