---
name: check
description: Select Domosenso checks for the current diff and explain the scope, results and any failures. Use before a commit, after changing a component, a tool, a schema, AGENTS.md or a skill, and whenever asked whether the repository is green.
---

# check

Follow [Choosing checks](../../../docs/CHECKS.md) from the task worktree in Codex and Claude Code.
During edits run the affected tests first. Before each commit run `python3 tools/ci_scope.py --commit`.
Run `git fetch origin main --tags` before branch checks. Stop on conflicting tags and investigate.
Check that the profile covers all consumers. For NG expect `ramka-ng` for views and
`ramka-ng-ha` for changes that also affect the package. Keep every Chrome case for
`ramka-ng-runner`. Keep integration coverage for changes
to HA behavior. Check the branch release preflight and report any refusal before publishing.
Preview the branch with `python3 tools/ci_scope.py --plan`. Once independent
review is complete, run `python3 tools/ci_scope.py` once on the final revision before opening or
updating the PR. Repeat for a changed revision or base. Reuse evidence for an identical successful
run. Use `python3 tools/ci_scope.py --full` for uncertain bases, broader risks or a whole-repository
health check. Use the full catalog command below for release verification.
Never narrow a failed run to obtain a pass. Preserve staging and demo requirements.
Report the selected scope, omitted checks and extra evidence. A partial result can satisfy
the selected PR checks. It cannot establish full catalog health or certify a release.

## Full diagnostics

Run from the repository root. It needs `uv`, node 22 or newer (`npm install` once) and Docker; it
flashes nothing and talks to no Home Assistant instance. A full run can exceed ten minutes (each
`ha-check` starts a container), so run it in the background where the tool allows. pytest runs on
every CPU; browser, HA, ESPHome and staging steps run side by side, `CHECK_JOBS` at a
time (default 4, `CHECK_JOBS=1` one by one): `started <step>` as each begins, then their blocks in
order once all have finished.

```bash
tools/check-all.sh
```

The script keeps going after a failure. Its last line is `all checks passed` (exit 0) or
`failed: <step>` once per failed step (exit 1). Each step prints `==> <step>`, its output, then
`ok   <step>` or `FAIL <step>`. Read the output of every failed step:

| step | passes when | when it fails, look at |
|---|---|---|
| `agents_check` | `0 error(s)` | `ERROR` lines: AGENTS.md over 32,768 bytes, CLAUDE.md with text of its own, skill front matter, skill links (fix links with `uv run tools/install_skills.py`) |
| `pytest` | `N passed` | the `FAILED tests/...::name` lines, then that test's assertion |
| `npm test` | `ℹ fail 0` | the `✖` lines of node's test runner and the assertion under each |
| `catalog_check --strict` | `0 error(s), 0 warning(s)` | `ERROR` / `WARNING` lines; with `--strict` a translation key missing in `de` or `pl` fails too |
| `ha-check <component>` | `fresh: 0 errors (...)` | the `error [domain]` lines; `error [log]` lines are invalid automation-blueprint instances or options this Home Assistant does not know (SPEC-081), which `check_config` itself lets through with exit 0 |
| `esphome-check <component>` | every device file `config ok` | `config FAIL <file> (see <work dir>/<file>.out)`: open that file |

A single step can be rerun on its own: `uv run pytest -q tests/<file>.py`,
`tools/ha-check.sh <component>`, `tools/esphome-check.sh <component>`,
`uv run tools/catalog_check.py --strict`, `uv run tools/agents_check.py`.

Report: one line per step, `ok` or `FAIL` with the first cause. Do not call the repository green
while any step failed or did not run (say which, for example Docker not running).
