# Choosing checks for a change

From a named task worktree, fetch the comparison branch and install the project's locked
dependencies as described in [local development](LOCAL_DEVELOPMENT.md). Use the same procedure
with Codex, Claude Code or a terminal.

## When to run each check

1. While editing, reproduce the failure and run focused tests for each fix. Run a specific HA
   or browser scenario early when the change depends on it.
2. Before a commit, check the intended edits against HEAD. The selector includes staged,
   unstaged and untracked files. Tests run on disk, so keep the index and working files in sync.
   Check the plan if needed and then execute it.

   ```sh
   python3 tools/ci_scope.py --commit --plan
   python3 tools/ci_scope.py --commit
   ```

3. Before opening or updating a PR, fetch the base and preview the entire branch. Finish
   independent review, fix any findings and run the selected checks on the final clean revision.

   ```sh
   git fetch origin main
   python3 tools/ci_scope.py --plan
   python3 tools/ci_scope.py
   ```

Record the revision, base, scope, results and omissions. Reuse a successful run only with the
same revision, base, scope and environment. Repeat after changes. Never narrow a failed check
to obtain a pass. If the base cannot be refreshed, the PR targets another branch or the risk
exceeds the plan, run `python3 tools/ci_scope.py --full` for the website and catalog locally.
Keep [screen acceptance](HOME_STAGING.md#screen-changes) and the
[demo decision](LOCAL_DEVELOPMENT.md) separate.

## Local commit checks

`--commit` is local only. With a readable diff it skips containers, browser checks and web builds.
For one supported component it runs agent, catalog content, selection, component and strict catalog
checks. Ramka includes its Node tests. Air-only edits use the Ramka Node suite and skip Python
render tests. Documentation and agent checks stay as below. Website edits require
`npm ci --prefix website` after dependency changes and run lint, types and unit tests.
Version-only and broader edits use `tools/check-all.sh --local` (all Python and Node tests,
agent files, strict catalog and website export), plus web checks for mixed website edits.
An unreadable Git comparison falls back to full verification.

For example, after committing shared renderer changes, editing just the NG Air page selects
`ramka-air` for the next commit. The reviewed branch still selects `full` because it includes
the renderer. A local commit check cannot provide release evidence.

## Reviewed branch and GitHub Actions

| Scope | Paths | Checks |
| --- | --- | --- |
| docs | CONTRIBUTING.md, component README and UPGRADE files, Markdown under docs/, design HTML and images under docs/design/ | Agent files, docs, catalog content including privacy, selection, Ramka dashboard documentation and release preflight tests, strict catalog and website export |
| agents | AGENTS.md, CLAUDE.md, skill instructions, their discovery links and tests/test_agents_check.py | Content and selection checks, agent workspace, strict catalog and export |
| website | Files under website/ or root README.md | Content checks plus website, IndexNow and publication tests. The website workflow runs lint, types, tests, build and browser checks. |
| version | Only a supported component's version line and optional README/UPGRADE | All checks in `tools/check-all.sh --local` |
| ramka-air | Only NG Air pages, their dedicated widgets and tests, optionally with the same notes and version bump | All `--local` checks plus Chrome for the Air headers, dashboard home, near and far views with visible CO₂ readings, and short Ambient views (currently 20 of 220 cases) |
| plants, lights, ramka | One component's templates, cards, themes or translations, optionally with its README, upgrade notes and render test or version bump | All Python and Node tests, strict catalog, exports, staging, Recorder, Ramka configuration and the scenarios below |
| full | Any other change, including structural manifest changes, shared tools, workflows, schemas, mixed scopes and unknown impact | All catalog checks plus the website workflow in CI |

Only lights, plants and ramka qualify for version detection. Each Git delta must increase only
one top-level `version: X.Y.Z` line in an existing regular manifest. Other source edits keep
their own coverage. Changes to shared Ramka widgets or templates expand Air to Ramka.
The allowlist and Chrome case prefixes live in `tools/ci_scope.py`.

Component selection keeps the Ramka configuration variants for consumers. Plants also checks
hydroculture and the notices hub. Lights keeps the long presence test and real time windows. Ramka keeps the full
browser matrix, startup, notices hub and plant configuration. Other components use the full suite.
The website job always verifies the export against remote tags. Locally the website scope installs
the website dependencies and runs the web checks. This includes mixed changes with website files
or the root README, whose installation commands must match the site. Install Chromium first with
`(cd website && npm ci && npx playwright install chromium)`.

Report the scope, failures, omitted checks and any extra verification. A scoped success is partial
evidence. To check the entire catalog or investigate multiple failures, run `tools/check-all.sh`
without scheduler overrides. The selected run stops at a failed sequential prerequisite. Once
the parallel runtime checks start, they finish together and report elapsed seconds individually.
A successful `tools/check-all.sh --local` still omits the browser and container checks.
Locally, browser and container scenarios share the `CHECK_JOBS` limit (a positive integer, default four).
Actions requires Chrome for full and Ramka runs, including the release fallback.
The Air profile requires Chrome locally and on Actions.

## Comparison and release

The local branch selector uses the common ancestor with origin/main, the index, tracked edits and
untracked files. A rename counts both paths. GitHub checks the actual checkout against the PR
base SHA, merge group base SHA or push's previous SHA. Empty or unreadable comparisons, manual
dispatches and nightly runs at 02:17 UTC select full verification. Only older runs of the same
workflow for the same PR are cancelled.

Actions runs the catalog and browser jobs on separate runners to keep Chrome independent of HA
container load. Each selects its scope from the same event. The browser job runs the full matrix
for full and Ramka checks, the Air subset for `ramka-air`, and reports when Chrome is unnecessary.
The required `framework` job fails unless both succeed for the same nonempty scope and Git tree.
Neither part alone provides release evidence.

The required jobs stay named `framework` and `website` even on a short run. A full framework
success also records `full-catalog-<git-tree-id>`. Only this combination can replace the local
catalog check when tagging. A documentation merge with a pending release cannot substitute
a short check for full evidence. See [release and handoff](TEAM_WORKFLOW.md#local-checks-and-release-evidence).
