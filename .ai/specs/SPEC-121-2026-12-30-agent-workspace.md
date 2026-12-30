# SPEC-121 Agent workspace and onboarding

Status: approved 2026-12-30. Source: owner request for a common first run and safe
return to a home or multi-project workspace in Codex and Claude Code. Builds on
SPEC-120, the existing agent launcher and the repository workspace guard.

## Goal and placement

Give a new owner one way to start an assistant from a trusted checkout. Before an
edit, supply the rules for the project that owns the file. Keep the same workflow
when a session starts one directory above several projects. Home Assistant already
owns devices and configuration. Preparing a coding client belongs in reusable
operator tools. Keep the choice of projects and private home records local.

## Start

- After cloning and installing dependencies, run `uv run domosenso start`.
  Offer installed Codex and Claude Code clients. Accept `--agent codex|claude`
  for explicit selection. Do not start a client or change files in `--check`
  mode. `--json` is a noninteractive check with the usual CLI report and exit code.
- **Fresh catalog.** Reuse the launcher for a named linked worktree. Tell the
  assistant to use `onboard-home`. Offer an example, a new installation or an
  existing one. The owner chooses any new private project's location. Use
  `init --onboard` only for a new project.
- **Existing home.** Resolve the declaration, lock, catalog and instructions.
  Resume the owner's selected task worktree. If only a primary checkout is
  known, propose a new linked worktree. Never reinitialize or overwrite it.
- **Parent folder.** Reuse home discovery. List candidate projects and ask for
  ambiguous choices together. The parent supports discovery and planning.
  Open the selected worktree for edits. An assistant launched at the parent
  cannot use a shell directory change as evidence of child session startup.
  A direct home or catalog start needs no common parent folder.

## Rules and hooks

Reuse the existing Python guard and session records. Offer local Codex and Claude
project hook wiring during setup after showing its scope. Keep changes opt-in,
repeatable and reversible. Preserve unrelated settings and existing hooks.
Stop on incompatible customizations and explain how to integrate them. Never
change global settings, silently grant trust or run code discovered in a sibling.

1. On start, resume or context refresh, supply the verified repository, branch,
   revision, instruction locations and available skill names and descriptions.
   Use the checked-out project's own rules and links. Before planning across
   repositories, inspect each affected project's guidance. Keep unrelated
   projects and household contents out of the startup message.
2. On supported edit calls, resolve the destination and applicable nested
   instructions. Block the first edit if the required context is missing or
   stale. Supply the missing guidance and a concrete retry path. Invalidate
   context when the worktree, branch, revision or applicable rules change.
   Keep the guard against primary, detached, main and outside-worktree edits.
   Allow supported discovery and workspace setup through the existing workflow.
3. Distinguish files present, session hook observed and guard tested. Check the
   current client's own session evidence. Never use a previous session, a
   manually created marker or a successful script check as proof of activation.
   Missing trust needs a human decision in the client. A failed check must
   explain the next step without claiming that the session is protected.

## Compatibility and ownership

The framework owns the launcher, guard, templates and tests. The home owns its
instructions and local edits. Session evidence stays outside tracked files.
Keep existing commands, CI, manual home workflows and non-agent uses working.
Command options are additive. No automatic migration or new runtime dependencies.
No devices, HA integrations, entities, notices, target selection or deployment.

## Acceptance and limits

- Test a clean clone, a returning private project and a parent with two fictional
  repositories. Include missing clients, duplicate home IDs, nested instructions,
  conflicting settings, repeated setup and preservation of local files.
- Exercise both hook protocols, a missing or stale session, a branch change and
  an attempted cross-project edit. Verify a successful retry in the right
  worktree and a denied write leaves the destination unchanged.
- Verify activation separately in each real client with an isolated, approved
  test project. Report any unverified client. Run the existing CLI, workspace,
  skills and scoped checks. No live HA or device needed.
- Hooks can provide context and refuse intercepted calls. They cannot prove an
  agent understood a rule, chose every relevant skill or intercepted arbitrary
  shell writes. No shell parser, background service or new permission system.
