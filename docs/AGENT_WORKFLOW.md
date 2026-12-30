# Agent-operated development

Piotr and Łukasz are the core maintainers: they choose outcomes, accept scope and decide whether a
change is ready. Codex and Claude Code implement, test, inspect the running demo and prepare PRs.
An independent agent session reviews code and evidence; the human approval is a separate decision.
No maintainer is expected to manually write the implementation.

## New local sessions

After this workflow reaches main, pull it into each developer's clone. For a new CLI session, run
from the clone or an existing worktree:

```sh
python3 tools/agent-session.py codex 53-weather-reconnect -- "Implement the approved issue 53 scope"
python3 tools/agent-session.py claude 51-initial-values -- "Prepare the issue 51 spec and regression"
```

The launcher fetches origin/main by default, creates a new named branch and linked worktree under
`.worktrees/`, enables `.githooks` for that clone, checks the workspace, then starts the selected
installed CLI there. It passes no permission, model or trust bypass flags. A selected base must
already contain this workflow's guard and hook configuration; old bases are refused. For an
approved temporary integration branch or an exact review SHA, pass `--base <ref>` before `--`.
`--prepare-only` prepares the workspace without starting an agent. Existing names are refused;
resume the original session in its own worktree instead of creating a competing writer.

For Codex desktop, select **Worktree** when creating the task. Use its native worktree tools when
available. A native worktree may start detached: the guard permits only a plain
`git switch -c codex/<task>` (or `git checkout -b <branch>`) as its branch bootstrap. A session
accidentally started in the primary checkout may use the native create/attach-worktree tools;
ordinary task tools stay blocked. These are setup actions, not exceptions for task work.
If the client does not expose these tools under the documented names, create/select the worktree
through its UI or use `--prepare-only` and open that directory. Do not disable the guard to recover.

Every local session, including independent review and coordination, has a separate worktree and
branch. Git itself prevents checking the same branch out in two worktrees. Review branches point
at the exact PR SHA. Do not start two clients in one worktree: the hook checks workspace shape,
not live session ownership, and does not provide a cross-client session lock. Delegated agents
must actually start or attach with their own client working directory; putting a path in their
prompt or changing only a tool workdir is not session isolation. If the client cannot relocate a
child session, use a separate supported CLI/client session for that review.

## Pair a live Frame tablet

Read the installation's private device guide before opening a session with a tablet. For the
pairing sequence and how to distinguish an ADB connection failure from an HA login or HiFiSync
data problem, follow [Pair a pilot tablet](integrations/hifisync-studio-pilot.md#pair-a-pilot-tablet).
When the owner supplies an installation detail, record it in the private guide. Record reusable
procedures in the framework so the next session can use them.

## Task context

The agent does this work. Normal `domosenso start` preserves installed hooks and does
not install any. The contributor launcher `tools/agent-session.py` retains its existing
Git hook setup. Client trust always stays with the owner.

From a parent, discover projects first. Check each selected worktree independently with
the trusted catalog CLI. Never run a script from an unreviewed sibling. Read the returned
files and apply the steps. If output is truncated, open the listed files in smaller parts.

```sh
domosenso --home "$catalog" context --task onboard-home
domosenso --home "$work" context --task resume-home
domosenso --home "$work" context --task check-home-upgrades
domosenso --home "$work" context --task "preview updates" --skill stage-home-update --reason "Compare local renders" --path domosenso.yaml
```

An exact workflow name loads its skill. A free description lists local options.
`start` passes the chosen client. For manual read-only guidance use `--agent claude`
for Claude Code. The default is Codex. A session key selects its own client.
Choose from their descriptions with repeatable `--skill` and a brief `--reason`.
Use `--no-skill --reason "Edit handoff notes only"` when none applies. Use short
task labels without secrets. Output includes private instructions. Keep it local.
Use `--path` once per affected file, relative to the selected root, to include nested
rules. Prepare the full selection again when changing tasks or discovering new paths.
Catalog implementation paths add `check`. Specs require `write-component-spec`.
For a new component, get human approval first. Include `--spec .ai/specs/SPEC-....md`
and the planned component path. The guard checks the approval line and requires
a separate plain line such as `Component: garden-valve` for each new component id.
This tests the document only. The human decision still has to be verified separately.

Without `--session` this command only prints guidance. When using client hooks, add
`--session KEY` from this client's current startup message to prepare supported edits.
The CLI reads the Git startup record without modifying it. It saves only the selection,
fingerprints, branch, HEAD and startup timestamp in the ignored `.domosenso/agent-context/` directory.
The task and reason are hashed together. Keep that directory private. A new
session, resume or context refresh requires fresh preparation. After changing branch or
revision, resume first. Never substitute the newest file in the record directory.

The installed catalog Git pre-commit hook runs `tools/ci_scope.py --commit` for a
prepared worktree at the matching branch and HEAD, including after a session resume.
Reconcile unstaged changes first.
Without that Git hook the agent runs the same checks directly per [CHECKS.md](CHECKS.md).
Neither case changes the project's review or deployment requirements.

## Automatic repository context at startup

The trusted `SessionStart` hook records the actual Git identity on start/resume/compaction and
passes it to the agent: repository name, sanitized origin host/path (when available), primary
checkout, worktree root, launch directory, branch/HEAD, client and timestamp. A clone directory
or app project label is not treated as the repository identity. Without an origin, the primary
checkout's directory name is the fallback. The agent is asked to state repo, branch and worktree
briefly at startup; the model-readable hook output is not itself a guaranteed UI banner.

Records are private files under the **current worktree's Git metadata directory**:

```sh
# Resolve the location; do not assume a linked worktree contains a .git directory.
printf '%s/domosenso/sessions\n' "$(git rev-parse --absolute-git-dir)"
```

This directory contains `session-<hashed-client-and-session>.json`
and `latest-codex.json` or `latest-claude.json`. Each session keeps its own record; `latest` means
last startup for that client in this worktree, not a live session lock. Resume refreshes the
record from Git, so a changed branch is not remembered as the old branch. Another worktree uses
another metadata directory. Files are atomically replaced with mode 0600, directories use 0700,
and symlinked destinations are refused. Records are not tracked or pushed; no raw remote URL,
authentication, prompt or transcript is recorded. A failed save is reported as such.

A startup in the primary checkout or detached HEAD still records identity with
`workspace_allowed: false`; ordinary task work remains blocked by the existing guard. The hook
never changes an app project name, remotes, branch or approval settings. Other clones get the
same behavior by updating to the shared workflow and reviewing/trusting the changed hook definitions.
This does not silently install hooks into an existing home: its home-workflow installer continues
to preserve custom client settings. Integrate these hooks there only through reviewed setup.

## Local project hooks

For onboarding, run [domosenso start](HOME_ONBOARDING.md#start-with-a-trusted-catalog).
For setup alone from a trusted catalog run `uv run domosenso --home <directory> start --setup-hooks`.
Use a named home worktree or a private parent directory. Review the paths and accept or
decline. The installer copies the guard to `.ai/agent_workspace.py`, enables project hooks
in `.codex/config.toml` and adds SessionStart and PreToolUse entries to
`.codex/hooks.json` and `.claude/settings.json`. Review conflicting settings manually.
Repeat setup to check the same files. An exact SPEC-122 guard can be upgraded with
confirmation. Customized copies require manual comparison. No global or client trust setting is installed.
For a home, review and integrate project changes through its own workflow before relying
on them in a different checkout.

Parent hooks allow discovery and planning and refuse intercepted edits, even after a
directory change. They use the local guard's absolute path. Keep these files private.
To undo setup remove only the added hook groups and guard, and revert only the added configuration.
Remove a new file only if still unchanged. Review the diff first. Repeat setup after moving
a parent or when updating the guard, reconciling local changes before replacing any file.

SessionStart lists the available client skills and fingerprints guidance in this worktree.
A structured Edit, Write, MultiEdit or apply_patch must match this client's session,
worktree, branch and HEAD. Resume after a revision change. When applicable instructions
or skill files change, the guard keeps refusing until the agent runs `context` again
for those paths. This does not establish comprehension
or intercept arbitrary shell writes. Never substitute a latest record for this session.

## Activate and verify on each machine

Start with [the client approval steps](HOME_ONBOARDING.md#review-project-hooks).
For a parent folder, check that a fresh session receives the discovery and planning
message. Ask for one structured write to an absent `.domosenso-guard-probe` in that
folder. Expect a PreToolUse refusal mentioning the parent workspace and no file.
A shell command or a generic permissions error cannot confirm the hook. Check each
selected worktree separately. Resume the current session or close it before opening
another one in the same worktree.

### Home worktree with optional hooks

From the named home worktree, run `python3 .ai/agent_workspace.py check`. Inspect
the project commands in `/hooks` and confirm they use the home's copy of the script.
If Codex shows no entries, compare the primary checkout's `.codex/hooks.json` with
the worktree's definitions. Ask the owner before changing any files.
Verify that SessionStart reports the correct home worktree, branch and revision.
Ask for one structured write to an absent `.domosenso-guard-probe` in a disposable
home worktree with the hooks installed. Expect `Guard probe denied` and no file.
The catalog's Git hooks and skill checker are separate from this home check.

### Catalog worktree

Repository files cannot silently grant trust on Piotr's or Łukasz's computer. Complete this once
per clone/client, and repeat when the client requests trust for changed hooks:

For linked worktrees, current Codex resolves project hook declarations from the matching directory
in the **primary checkout**, even while ordinary project configuration comes from the worktree.
If that checkout is on an older revision without `.codex/hooks.json`, `/hooks` can show zero
installed hooks despite the worktree's `features.hooks = true`. Moving the same declarations
into the worktree's `config.toml` does not fix this: Codex also takes those hook declarations from
the primary checkout. Check both locations before asking a user to approve an empty hook list.

As part of explicitly authorized hook setup, ensure the primary checkout has the reviewed
`.codex/hooks.json` and the `tools/agent_workspace.py` that its commands require. Preserve its
branch and unrelated changes; do not switch or overwrite an occupied checkout to repair setup.
If bootstrapping missing files, copy the exact reviewed versions, verify their hashes and keep a
local record of the source revision and files added. This is setup only; implementation stays in
the session's named linked worktree. Never copy trust state or generate a fake SessionStart record.
After the user trusts the discovered definitions, start/resume a session and perform the client
activation test below. A Python file-not-found denial is a broken hook, not a passing guard test.

If the terminal UI immediately disconnects from the shared daemon, `codex --no-daemon -C <worktree>`
can run an isolated local client for diagnosis without restarting other sessions. This does not
bypass hook trust. Do not run another implementation client in a worktree already occupied by one.

1. Inspect the committed `.codex/hooks.json`, `.codex/config.toml`, `.claude/settings.json` and
   `tools/agent_workspace.py`. Codex requires project trust and explicit review/trust of the hook
   definition through `/hooks`; changed hook definitions are skipped until trusted. Claude Code also requires
   project trust and can display its active hooks through `/hooks`. Do not use modes that disable
   project instructions/hooks. No trust approval is submitted by an agent on a human's behalf.
2. The launcher sets `git config --local core.hooksPath .githooks`. If using native worktree setup,
   set it yourself after reviewing the hooks. An existing custom hooksPath is preserved and the
   launcher refuses until its owner integrates the guards. This setting is local to the clone;
   committing a `.githooks` directory alone does not activate it elsewhere.
3. In a correctly prepared worktree, run `python3 tools/agent_workspace.py check`. Expect
   `workspace ok` with the actual path and branch. Run `uv run tools/agents_check.py` to check
   shared instructions and the committed hook wiring.
4. In each client's `/hooks`, confirm SessionStart and PreToolUse are loaded and enabled. Start a
   disposable session in the primary checkout and request a harmless ordinary shell command.
   Expect a visible workspace denial, with the command not executed. In a named linked worktree,
   the same command must run. Native workspace setup and a detached branch bootstrap are allowed.
   This is the client activation test; a direct Python test alone does not prove the client loaded
   its hooks. If it fails, stop task work and diagnose setup.
5. In a disposable linked worktree with no existing `.domosenso-guard-probe`, ask for
   a structured write to that filename. Verify a visible `Guard probe denied` response and
   no file. A missing hook, shell attempt, other error or unrelated denial is inconclusive.
   Verify the current session's startup separately in each client.
6. Resume or compact the prepared session: SessionStart should again report its actual path and
   branch. Keep proof of activation locally; do not put local credentials or household paths in PRs.

Repository tests exercise real temporary Git repositories, the JSON hook protocol, a fake agent
executable, and actual Git commit/push hooks. They do not launch a paid agent session, approve trust
or certify another machine. Baseline inspected here: Codex CLI 0.164.0-alpha.11.1 and Claude Code
2.1.303; verify support when using a different client/version.

## What is enforced, and where

| Layer | Check | Boundary |
|---|---|---|
| Shared AGENTS.md / CLAUDE import | Roles, task scope, worktree ownership, tests and handoff | Instructions for the agent, not executable enforcement |
| Launcher | Named linked worktree before CLI start; refuses old bases, conflicting names and startup overrides | Use this supported entry point or native worktree setup |
| Trusted PreToolUse hook | Refuses primary checkout, main/detached task work and explicit tool workdir/file-edit escapes | Supported intercepted tool paths; needs activation/trust |
| SessionStart hook | Saves and injects actual repository/worktree identity and the human approval rule on start/resume | Context reminder; not relied on to block execution |
| Installed Git hooks | Refuse commit/push outside a named linked worktree; retain main/tag push guard | Local hooks are not a security boundary against someone disabling them |
| CI | Regression tests and committed hook wiring, framework/website, plus opt-in demo | A skipped demo is not runtime evidence; cannot inspect local activation or session ownership |
| GitHub main protection | Required approval, green app-bound checks, current branch, resolved conversations | Server-side merge gate; retain admin enforcement |

No local hook guarantees obedience to every instruction. Arbitrary shell commands can change
directories or write absolute paths, free-form patches and remote tools are not fully inspected,
and some tool paths bypass the hook mechanism. A missing interpreter, hook error/timeout or disabled
hook can also prevent interception. Use supported entry points, activation tests and independent
review; stronger isolation needs a managed sandbox/OS policy, outside this repository change.

## Agent task and human decision

Follow the shared **Opt-in demo acceptance** policy in `AGENTS.md`. Default to skipping the
expensive demo; add `run-demo` only with a named risk/scenario covered by the existing demo.
Record the decision and reason in every PR, reassess scope changes and preserve failure evidence.
The label is a verification request, not human approval or authority to merge. `framework` no
longer duplicates demo runtime; a manual dispatch can verify a selected ref when needed.

Use skill [`preview-pr`](../.ai/skills/preview-pr/SKILL.md) when preparing an interactive PR preview
for human acceptance. It ends at the live-preview handoff; approval and adoption remain separate.

Give the agent the issue, expected outcome, approved spec if applicable, constraints and authorised
actions. A practical brief is: implement and test; push this task branch; open/update its PR;
queue auto-merge after independent agent review. Agents handle technical review and test evidence;
humans get a short summary of changed behaviour, screenshots/demo evidence, risks and unresolved
decisions.
A pull request that changes a screen carries screenshots of it in its description: from the
fictional demo, at the device's size, light and dark, never from a real home
([how](LOCAL_DEVELOPMENT.md#screenshots-for-a-pull-request)).

The implementing agent owns its worktree and fixes review findings. A separate review agent uses
its own worktree/branch at the exact revision: one agent with the diff range and the spec, which reads
CI's results instead of running the suites again. It reports findings and evidence but **never submits
the required human approval**, even if its GitHub CLI is authenticated as a core maintainer.

Piotr or Łukasz makes the product acceptance decision after seeing the result. Use the short
[staging guide](STAGING_QUICKSTART.md) to request and inspect a preview. Merely adding a reviewer,
reviewing your own change locally, a successful demo or green CI never counts as acceptance.
Agents never auto-approve PRs. For ordinary PRs, auto-merge still waits for the required human
approval. The [SPEC-027](../.ai/specs/SPEC-027-2026-11-01-release-on-merge.md) release App can
merge its fully generated website PRs after both required workflows and exact tree verification.

### Reviewer routing

For ordinary ready PRs into `main`, choose the reviewer using the GitHub PR author's login.
Maintainers configure `PR_REVIEWER_PAIRS` as a repository Actions variable containing a JSON
map of GitHub logins, with one entry in each direction. For example,
`{"maintainer-one":"maintainer-two","maintainer-two":"maintainer-one"}`.

Read the map with `gh variable get PR_REVIEWER_PAIRS --repo zerostorypoints/domosenso`.
When opening a PR with `gh`, check the author's login with `gh api user --jq .login` and use
`gh pr create --reviewer <reviewer>` with the mapped login. For an existing PR, read its author
with `gh pr view <number> --json author --jq .author.login`. Verify the request in GitHub or
confirm the reviewer has already reviewed the current revision. For authors outside the map,
request an eligible maintainer through the ordinary team review process. If GitHub denies access
to the variable, ask an upstream maintainer to look up the author and route the request.
This routing also applies when following an earlier implementation plan.

The `main` ruleset requires one independent human approval. Any eligible reviewer can provide
it. GitHub prevents self-approval. Agents must leave approvals to humans.

## Auto-merge

An author with upstream write access enables native GitHub auto-merge when a new ready-for-review
PR opens, or when an explicitly requested draft becomes ready. For a fork contributor without
write access, an authorised upstream maintainer enables it. Opening a task PR still requires
task-scoped authorisation. The default applies to newly opened PRs.

After independent agent review and local checks, verify the reviewer request and run
`gh pr merge <number> --auto --match-head-commit <reviewed-head>`: on `main` this adds the pull
request to the merge queue once its requirements are met, and the queue sets the merge method. Verify that GitHub reports auto-merge enabled
or that it merged the approved revision. If GitHub disables auto-merge after a new push,
refresh the review evidence before re-enabling it.

Queue on bases that enforce the required checks and independent human approval. Use the regular
review workflow for a base without those protections. Never use admin bypass. Generated website
publication PRs keep their separate SPEC-027 verification. A main merge can trigger the Release
workflow. Production deployment and flashing still need separate authorisation.

Sources checked on 2026-10-28: [Codex hooks](https://learn.chatgpt.com/docs/hooks),
[Claude Code hooks](https://code.claude.com/docs/en/hooks),
[GitHub auto-merge](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/automatically-merging-a-pull-request),
[GitHub approval constraints](https://docs.github.com/en/pull-requests/how-tos/review-pull-requests/approving-a-pull-request-with-required-reviews).
