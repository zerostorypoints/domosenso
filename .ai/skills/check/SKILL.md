---
name: check
description: Select Domosenso checks for the current diff and explain the scope, results and any failures. Use before a commit, after changing a component, a tool, a schema, AGENTS.md or a skill, and whenever asked whether the repository is green.
---

# check

Follow [Choosing checks](../../../docs/CHECKS.md) from the task worktree in Codex and Claude Code.
During edits run only the tests of what you change. Before each commit run `python3 tools/ci_scope.py --commit`.
Before opening or updating the PR, once independent review is complete, run `git fetch origin main --tags` (stop
on conflicting tags and investigate), look at `python3 tools/ci_scope.py --plan` and run `python3 tools/ci_scope.py`
once on the final revision. It names the affected tests; add what the change depends on (`tools/ha-check.sh <id>`,
browser cases of a changed screen, staging, the demo). Repeat for a changed revision or base.
The full set runs once, in CI: do not repeat it locally. Use `python3 tools/ci_scope.py --full` for an uncertain base,
to reproduce a CI failure or for a whole-repository health check. Never narrow a failed run to obtain a pass.
`queue: waiting for ...` means another session's heavy check runs first: wait, do not start a second copy.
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
