# Choosing checks for a change

From a named task worktree, fetch the comparison branch and install the project's locked
dependencies as described in [local development](LOCAL_DEVELOPMENT.md). Use the same procedure
with Codex, Claude Code or a terminal.

```sh
git fetch origin main
python3 tools/ci_scope.py --plan
python3 tools/ci_scope.py
```

The first Python command previews the selection. The second recalculates it and runs the checks.
Run it before committing. Repeat after changing the files or updating the branch. If the base
cannot be refreshed or the PR targets another branch, use `python3 tools/ci_scope.py --full`.
This runs the website and catalog locally, as does an unreadable comparison. Keep the existing [screen acceptance](HOME_STAGING.md#screen-changes)
and [demo decision](LOCAL_DEVELOPMENT.md) for changes that need them.

## What runs

| Scope | Paths | Checks |
| --- | --- | --- |
| docs | CONTRIBUTING.md, component README and UPGRADE files, Markdown under docs/, design HTML and images under docs/design/ | Agent files, docs, catalog content including privacy, selection, Ramka dashboard documentation and release preflight tests, strict catalog and website export |
| agents | AGENTS.md, CLAUDE.md, skill instructions, their discovery links and tests/test_agents_check.py | Content and selection checks, agent workspace, strict catalog and export |
| website | Files under website/ or root README.md | Content checks plus website, IndexNow and publication tests. The website workflow runs lint, types, tests, build and browser checks. |
| plants, lights, ramka | One component's templates, cards, themes or translations, optionally with its README, upgrade notes and render test | All Python and Node tests, strict catalog, exports, staging, Recorder, Ramka configuration and the scenarios below |
| full | Any other change, including version manifests, shared tools, workflows, schemas, mixed scopes and unknown impact | All catalog checks plus the website workflow in CI |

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
Actions requires Chrome for full and Ramka runs, including the release fallback.

## Comparison and release

The local selector uses the common ancestor with origin/main, the index, tracked edits and
untracked files. A rename counts both paths. GitHub checks the actual checkout against the PR
base SHA, merge group base SHA or push's previous SHA. Empty or unreadable comparisons, manual
dispatches and nightly runs at 02:17 UTC select full verification. Only older runs of the same
workflow for the same PR are cancelled.

The required jobs stay named `framework` and `website` even on a short run. A full framework
success also records `full-catalog-<git-tree-id>`. Only this combination can replace the local
catalog check when tagging. A documentation merge with a pending release cannot substitute
a short check for full evidence. See [release and handoff](TEAM_WORKFLOW.md#local-checks-and-release-evidence).
