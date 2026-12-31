# Start or resume a private home

Open a trusted catalog worktree in Codex or Claude Code and ask in your own language,
“Help me set up my home” or “Continue with my existing installation”.
The agent runs [onboard-home](../.ai/skills/onboard-home/SKILL.md) and handles local commands.
Choose an outcome first, for example showing temperatures already measured by HA.
You keep control of accounts, credentials, publication and writes to the running home.

## Start with a trusted catalog

After cloning and running `uv sync`, run `uv run domosenso start`. Choose an installed
Codex or Claude Code CLI, or specify `--agent codex` or `--agent claude`. The catalog
launcher offers a named worktree at the clone's current commit. Review that choice.
The client may ask for project trust. The agent runs `domosenso context --task onboard-home`
to read the catalog workflow and offer a demo, a new installation or an existing one.
No hook setup is required. Normal startup leaves Git and both clients' settings alone.
Existing projects, including the catalog, may already contain hook definitions.

For a return visit use the same trusted catalog from a home worktree or its parent.

```sh
uv run --project <catalog> domosenso start --check
uv run --project <catalog> domosenso start
uv run --project <catalog> domosenso --home <selected-worktree> start --agent codex
```

Use a dedicated workspace directory. Setup refuses to write global client settings.
A parent lists direct projects and waits for an explicit selection even with one match.
Select only projects whose Git configuration you trust. Verify duplicate identifiers against the
journal and select the intended worktree explicitly. A clean primary checkout can create
a sibling task worktree. Check that the selected branch and local catalog are correct.
A returning home keeps its declaration, lock, notes and customizations. For a project
without agent instructions, read its README and contribution guide.

## Review project hooks

Optional. For a home or parent, request `domosenso --home <directory> start --setup-hooks`
only when you want protection before supported edits. Review the proposed files.
For everyday use the agent follows [task context](AGENT_WORKFLOW.md#task-context)
and the project's checks. Without active hooks the editor can still write directly.

A hook runs a local command when your coding assistant starts or tries to use a tool.
`SessionStart` tells the assistant which project and rules apply. `PreToolUse` checks
supported edits before they happen. **Codex asks separately for project trust and hook
approval.** An enabled hook can still be waiting for approval.

1. Open the directory you want to use. Check the source and command for both hooks.
   The catalog uses `tools/agent_workspace.py`. A home or parent with
   [optional hook setup](AGENT_WORKFLOW.md#local-project-hooks) uses
   `.ai/agent_workspace.py`. In a parent, both commands end in `parent`.
   Hooks can run outside the sandbox. If you see another path or an unexpected command,
   leave it unapproved and ask the assistant to check the source.
2. Follow the steps for your client. Approve only the commands you reviewed.

   | Client | Where to review |
   | --- | --- |
   | Codex for Mac | Open **Settings → Hooks → From Projects**. Find your project and choose **Trust** for `SessionStart` and `PreToolUse`. If **Review hooks** appears near the message box, select those two entries and choose **Allow selected** instead. |
   | Codex CLI | Open `/hooks` or choose **Review hooks** on startup. Inspect the two project entries and confirm the ones you trust. |
   | Claude Code | Review the project trust prompt when you open the folder. Use `/hooks` to check both events and their commands in `.claude/settings.json`. |

3. Resume your session or close it before starting a new one in the same worktree.
   Sessions in other worktrees can stay open. Ask the assistant to report the startup
   guidance it received and [test the guard](AGENT_WORKFLOW.md#activate-and-verify-on-each-machine).
   In Codex, look for both **enabled** and **trusted**. If the entries are missing, use
   **Reload hooks** in Settings and check the selected folder. A linked worktree may also
   need the definitions in its primary checkout.

In a parent folder the startup message describes discovery and planning. An intercepted
edit should be refused and point you to the selected project's worktree. Open that
worktree separately and check its own session before editing. Repeat the review if a
command changes. `start --check` and `start --json` inspect files only. They report
session and guard activation as unverified even after a successful client test.

## Choose a path

| Starting point | First useful result |
| --- | --- |
| Just exploring | Walk through the fictional [demo](../examples/demo-home) without private data or access. |
| Existing private project | Read the matching declaration, journal and evidence. Resume without init. |
| Existing installation without a project | Inventory a local copy. Identify local extensions and gaps before accepting ownership. |
| Running HA | Read available devices and integrations, then show what works and what is missing. Request host access only when needed. |
| No HA yet | Choose a supported host. Review installation, then let the owner complete HA setup. A project can start offline. |
| Standalone tablet | Identify which device runs HA. Follow the [Frame guide](FRAME_INSTALLATION.md) and preserve the device's own data. |

A display using a NAS is a client of that NAS. A tablet running HA is a distinct backend.
A device may change homes. Resolve the current assignment from private evidence each time.
Use HA's own areas, devices, accounts, history and integrations before adding components.

## Agent procedure

Let CATALOG be the verified framework worktree and WORKSPACE the owner-selected parent directory.
Read the rules and skills from the actual revision in use. For every new session or handoff
check the primary checkout, working tree, branch and private owner before any change.
Use [the project workflow](AGENT_WORKFLOW.md) for catalog work.

### Find a project

```sh
uv run --project "$CATALOG" domosenso homes --root "$WORKSPACE" --json
```

Only immediate, non-hidden directories with domosenso.yaml are inspected. Directory links
are skipped. The checkout hint distinguishes a .git directory, a Git file (usually a linked
worktree, possibly a submodule), and an exported directory. Confirm Git identity before use.
When several checkouts share a home id, Git must list them as worktrees of one
repository. Each stays visible so the agent can select the intended branch explicitly.
Separate clones, exported copies and unverified checkouts still trigger a duplicate warning.
The command neither connects to HA nor chooses a target. A declared project has an id and
readable declaration and lock. A missing id or lock, an invalid file or duplicate id needs
reconciliation. Check older checkouts and nested profiles separately. Do not initialize a
replacement just because an expected directory was absent. Ask about ambiguous homes.

### Prepare a new local project

Use a fresh private directory **outside** the catalog. Set PRIMARY to the permanent location,
WORK to a separate empty task path, and HOME_ID to an unused, stable slug independent of
the hardware and worktree name. Confirm repository creation and location with the owner.
Use the normal local Git identity. No GitHub account is needed for local work.

```sh
git init -b main "$PRIMARY"
git -C "$PRIMARY" commit --allow-empty -m "Start private home"
git -C "$PRIMARY" worktree add -b setup/home "$WORK" main
```

Choose one of the following init examples. Use a stable clone or catalog URL for SOURCE,
independent of temporary checkouts. PROFILES are `unknown`, `container`, `haos` and
`standalone`. Plain init stays available for scripts that need only a declaration and lock.

```sh
uv run --project "$CATALOG" domosenso --home "$WORK" init --catalog "$SOURCE" --id "$HOME_ID" --onboard unknown
```

For offline adoption use the actual profile and an unencrypted backup or configuration root.

```sh
uv run --project "$CATALOG" domosenso --home "$WORK" init --catalog "$SOURCE" --id "$HOME_ID" --onboard standalone --backup "$COPY"
uv run --project "$CATALOG" domosenso inspect --backup "$COPY" --json
```

For an incomplete configuration export, add `--snapshot FILE` to both commands only
after confirming the snapshot belongs to that installation and period. Without evidence,
treat missing HA versions and module registrations as unknown. The backup stays external. The home receives a short initial summary in docs/HOME.md, client
instructions, ignore rules and the shared staging workflow. Never feed untrusted archive text
into instructions. Record evidence dates, actual client, remaining questions and decisions
in the owner's language. A copied HA version cannot establish ownership. A blank lock is
expected until each component is reconciled. Preserve local files and compare candidate
renders with the approved baseline. Use component `adopt` only for an exact match.
See [inspection](INSTALLATION_INSPECTION.md) and [staging](HOME_STAGING.md).

With a verified Container or HAOS target and no backup, the skill can instead pass the usual
init target flags. Failed target checks retain the declaration for repair. Never invent SSH
or Docker settings for a tablet. Keep credentials, backups and raw reports outside Git.
Choose a separate private folder for archives. The CLI's private link command considers all
non-hidden files under the home's private id. Onboarding rejects an occupied private folder.

### Return to the home

- Inspect the diff, ignored paths and workflow links for both clients. Run status and save
  the reviewed home files on the local task branch. For a new, local-only project make the
  reviewed setup available in its permanent directory with a local fast-forward after checking
  that it is still the untouched empty base. For existing remotes use the home's review policy.
- On the next request use the private repository and a new named worktree from that setup.
  Read AGENTS.md, docs/HOME.md and the latest journal. Recheck the catalog version,
  private directory, local changes, measurements and current installation. Use the existing
  workflow installer on an owned worktree for upgrades, preserving edited instructions.
- Show a short proposal with available capabilities, missing data and a preview. Get explicit
  approval before production changes. Verify against the baseline. Record the outcome and
  unresolved checks. Publication remains optional and separate.
