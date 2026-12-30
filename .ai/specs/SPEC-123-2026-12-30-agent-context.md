# SPEC-123 Agent context and skill enforcement

Status: approved 2026-12-30. Source: owner request for the same project rules from
a parent workspace, a catalog and a home. Extends SPEC-122.

## Goal and placement

Give the agent the actual rules and selected workflow before a supported edit.
This belongs in shared operator tools. No HA change, devices, integrations,
entities, notices, network calls or new runtime services.

## Inputs and outputs

- Run `domosenso [--home WORKTREE] context --task TEXT --session KEY` in the
  chosen linked checkout with optional enforcement. Use the key from this client's SessionStart. Never
  assume the latest record belongs to this task. Parent discovery stays read-only.
- Use project skill descriptions to choose repeatable `--skill NAME` and explain
  the choice with `--reason TEXT`. If none applies require an explicit
  `--no-skill` and reason. Recognise unambiguous workflow names and paths.
  Use repeatable `--path FILE` for additional nested rules. Require the catalog's
  check skill for implementation. A spec uses write-component-spec. New catalog
  components require new-component and an approved, relevant `--spec`.
- Emit the local instructions including the home handoff when present, applicable
  nested rules and selected SKILL.md bodies. Normal CLI reporting and --json
  apply. Keep this output private. Bind the choice and fingerprints to the
  same Git-local session record. The sandbox can only read Git metadata, so write
  the receipt in ignored .domosenso/agent-context. Never store rule bodies or household details in Git.

## Enforcement and compatibility

Owner decision 2026-12-30. Default onboarding uses instructions and context
without installing hooks. Omit --session for read-only guidance. No record
is created and no edit protection is claimed. Existing hooks remain in place.
Offer installation only through explicit start --setup-hooks.

- SessionStart explains the next step. The structured edit hook checks the
  client's own session, worktree, branch, revision and applicable file hashes.
  Reject stale or missing preparation on every retry. Resume after a revision
  change. Retain the diagnostic guard probe. Never grant trust or carry context
  between projects. Read-only exploration remains available.
- Use the existing catalog pre-commit hook to enforce scoped checks in prepared
  worktrees. A failing check prevents the commit. Keep non-agent workflows
  available. Preserve existing settings and custom guards on setup. Document
  upgrade from the previous stock guard and verify a second setup is a no-op.
- Additive CLI. Framework owns the guard, workflow and shared tests. Homes own
  their guard copies and local rules. No production, publication or credentials.
  No shell parser. Content delivery cannot prove comprehension, human approval
  authenticity or completion of manual steps. Human decisions stay with owners.

## Acceptance

Test Codex and Claude hook protocols, parent discovery, current catalog and two
returning homes, and a fresh onboarded home. Cover wrong sessions, invalid
choices, escaping paths, missing or changed nested rules, retries, spec and
commit gates, and preserved customizations. Distinguish isolated tests from
actual client activation. Run the existing workflow and scoped catalog checks.
