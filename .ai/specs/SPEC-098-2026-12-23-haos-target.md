# SPEC-098: Home Assistant OS as a deploy target

Status: approved 2026-12-23 (maintainer: as written, Protection mode off under the limits in Decision)
Source: the maintainer, onboarding a home whose Home Assistant runs as Home Assistant OS. Related: #271 (its "deploy target for Home Assistant OS" starting point; the
radio components stay there).

## Goal

A home on Home Assistant OS (HAOS) gets the same `check-target`, `deploy --plan`, `--apply`,
`rollback`, `snapshot` and `verify` as a home on Home Assistant Container, with the same guarantees:
a backup before every write, a config check that counts blueprint errors, an automatic restore on
failure, a restart that is proven to have happened.

Placement test (`docs/PRINCIPLES.md`): Home Assistant has no way to install a rendered, versioned
set of files with a plan and a rollback. Every HAOS home needs it, so it belongs in the catalog's
tools. Backups of the whole system are something HAOS already has: Domosenso uses them and does not
rebuild them.

## Today

Read in the code at 346a56b8:

- `targets.kind` is `local-docker` or `ssh-docker` (`schemas/home.schema.json`, `home.py`).
- `SshDocker` does every file operation, `check_config` and the process check with
  `docker exec` inside the Core container, on `/config`. The target's `config` path on the host is
  used by `check-target` alone.
- `deploy --apply` restarts Core through the `homeassistant.restart` action and proves it with
  `s6-svstat`. `rollback` uses `docker restart` instead.
- `host.installs` is in every manifest and no tool reads it. All components declare `haos` except
  `backup` and `remote-access`.

Read from a running HAOS 18 over the websocket:

- `supervisor/api` with endpoint `/info` answers an administrator's token; `hassos` holds the OS
  version.
- SSH is closed until the owner installs an app for it.

Read upstream on 2026-12-23:

- The app *Advanced SSH & Web Terminal* (`a0d7b954_ssh`, hassio-addons/app-ssh) takes public keys,
  says it logs in as root whatever the user name (only an interactive login does: Amendment 1), and declares `docker_api: true`. Docker works only with
  the app's *Protection mode* off. With it on, its `docker` wrapper prints
  `PROTECTION MODE ENABLED!` and fails.
- The official app *Terminal & SSH* (`core_ssh`) does not declare `docker_api`.
- SSH to the HAOS host itself (port 22222, key from a USB drive) gives full Docker access; Home
  Assistant documents it for developers, not for end users.
- The Supervisor's config check returns its log only when the check fails. An invalid
  automation-blueprint instance is a log line with exit code 0 (AGENTS.md, Validation), so this
  check would pass a broken configuration without a word.

## Decision

A new target kind, `ssh-haos`, that reaches Docker through *Advanced SSH & Web Terminal* and
reuses the `SshDocker` file operations unchanged.

```yaml
targets:
  production:
    kind: ssh-haos
    host: domosenso@homeassistant.local
    url: http://homeassistant.local:8123
    token_file: ~/.config/domosenso/demo-home.token
```

Alternatives:

| way | why not |
|---|---|
| file access only, Protection mode on | no `check_config` with its log, so broken blueprints pass; no proof of the restart |
| `ssh-docker` with the container's name typed in | may already work, but `rollback` restarts Core behind the Supervisor's back, `check-target` advises `sudoers`, and nothing refuses `backup` |
| the HAOS host on port 22222 | documented for developers; needs a USB drive at the machine |
| a Domosenso app for HAOS | the cleanest access in the long run, but a new product to build, publish and keep secure |

**The cost, said to the owner before they decide:** with Protection mode off, whoever holds the SSH
key has full control of the machine. The skill therefore asks for key-only login (empty password),
no port forwarding on the router, *Start on boot* and *Watchdog* off, and the app started
before a deploy's first read and stopped after its `verify`, which needs it too. The owner changes these settings; no tool or agent does.

## Inputs

Fields of an `ssh-haos` target:

| field | type | default | example |
|---|---|---|---|
| `host` | string, required | none | `domosenso@homeassistant.local` |
| `url` | string, required | none | `http://homeassistant.local:8123` |
| `token_file` | string, required; an administrator's token | none | `~/.config/domosenso/demo-home.token` |

`container`, `config` and `docker` are refused for this kind: on HAOS they are always
`homeassistant`, `/config` in the container, and `sudo -n docker` (Amendment 1). An SSH port other than 22 goes into
`~/.ssh/config`, as for `ssh-docker`.

`init` gains `--kind ssh-haos`. Without `--kind` it chooses as today.

## Behaviour

1. **`check-target`**, read-only, stops at the first failure:
   - `ok api`;
   - `ok haos <version>`, from `supervisor/api` `/info`. `FAIL haos: ...` when there is no
     Supervisor, when `hassos` is empty (a Supervised install, not supported) or when the token is
     not an administrator's;
   - `ok ssh`;
   - `ok docker`. `FAIL docker blocked by Protection mode` when the wrapper's text or an
     unreachable Docker socket is seen; no `sudoers` line for this kind;
   - `ok config`: `/config/configuration.yaml` tested inside the container.
2. **`deploy`**: plan, hash, backup, copy, `check_config` and restore as for `ssh-docker`. Core
   restarts through `homeassistant.restart`, as today.
3. **`rollback`** on `ssh-haos` restarts the same way and waits for the new Core process. It never
   calls `docker restart`: the Supervisor owns that container. The other kinds keep their behaviour.
   With no such fallback, a restart that fails says that the files are already restored and that
   Home Assistant has to be restarted by hand, and that `rollback` must not be run again: a second
   one would undo the deploy before this one.
4. **`snapshot`** reads the kiosk users' profiles on `ssh-haos` too.
5. **`host.installs` is enforced** in a home with an `ssh-haos` target: `add`, `update` and
   `deploy --apply` stop before any write with `FAIL not for Home Assistant OS: <id>[, <id>...]`
   when the manifest does not list `haos`. `deploy --plan` prints `not-for-haos <id>` per component.
   A manifest that
   cannot be read is a warning in the plan, as for `ha_min`. Homes without such a target see no change.

## Devices and integrations

No device. One app, installed by the owner: *Advanced SSH & Web Terminal*. The version tested is
recorded in `docs/getting-started.md` after the field test. No HACS or firmware dependency.

## Provides and consumes

No entity, event or component contract changes. No component version changes.

## Artifacts and ownership

Rendered files keep their layers (managed, instance, local). On the target the tool writes what it
writes today, `.domosenso/` included. The app and its settings belong to the owner.

Changed here: `schemas/home.schema.json`, `tools/domosenso_cli/` (`home`, `targets`,
`check_target`, `deploy`, `snapshot`, `cmd_home`), tests, `docs/COMPATIBILITY.md`,
`docs/COMMANDS.md`, `docs/getting-started.md`, `README.md`, the skill `onboard-home`.

`onboard-home` for HAOS: recognises it, explains the app and its cost, and replaces the `backup`
step: the owner turns on Home Assistant's automatic backups with a copy off the machine, and a
fresh backup exists before the first `--apply`. The first component is then one that declares `haos`.

## Compatibility

Additive on STABLE surfaces: a new `kind`, `init --kind`, new `check-target` and `deploy` lines,
new `FAIL` reasons. `container` and `config` stay required for the two existing kinds. Existing
homes change nothing, and their plan hashes stay the same. No bridge and no `UPGRADE.md` entry;
`docs/UPGRADE_NOTES.md` is not touched, since no home has to act.

## Notices

The change tells people in the home nothing. No `notices.yaml` changes.

## Tests

Written first, each failing without the change:

- schema and loading: a valid `ssh-haos` target; a missing `host`; `container`, `config` or
  `docker` refused; the old kinds still need `container` and `config`;
- the exact commands: file operations go to `docker exec ... homeassistant`; no code path of this
  kind issues `docker restart`;
- `check-target`: each line above, Container, Supervised, a non-administrator token, both forms of
  the Protection mode failure;
- `rollback`: restart through the action, the new process awaited, a restart that never happens;
- `host.installs`: `add`, `update`, `--plan` and `--apply` with `backup`, nothing written on a
  refusal; a Container home unaffected, its plan hash unchanged;
- `init --kind ssh-haos` writes the target; `snapshot` reads the profiles.

`tools/ci_scope.py` selects the rest. `ha-check`, `esphome-check` and the demo are not affected: no
component changes.

**Field test, required before the docs say "supported":** on a real HAOS, `check-target`,
`snapshot`, `deploy --plan`; then, on the owner's typed yes and with a fresh Home Assistant backup,
`--apply` of one component, `verify`, `rollback`, `verify`. Until it passes the docs say
"implemented, not yet tested in a home".

## Website impact

`getting-started` and the installation pages say HAOS is not supported. They change after the field
test, not with the merge.

## Out of scope

- Supervised installs, and Home Assistant Core in a Python environment.
- Apps in place of a component's `artifacts.services` (`frame-bridge`, `mosquitto`, `cloudflared`).
- `backup` on HAOS; Home Assistant's own backups do that job.
- Installing or configuring apps, updating HAOS, Zigbee and Thread (#271).
- Reaching a home from outside its network; an existing VPN works as any network does.

## Open questions

Inference, to be settled read-only on a real HAOS before the code relies on it:

1. `s6-svstat` and its service path are the same in the HAOS Core image. Expected, since the
   machine image is built on the Container image; not tried.
2. A command sent over SSH without a login shell may find the real `docker` client before the app's
   wrapper. Protection mode would then show as an unreachable socket, hence the two forms above.
3. The app's login shell (`zsh`) parses the quoted commands as `sh` does. Expected; not tried.

Answered by the maintainer on 2026-12-23:

4. Is Protection mode off, limited as described under Decision, acceptable for a home? The
   alternative is weaker checks. Yes.

## Amendment 1 (2026-12-23): what a running HAOS showed

Read-only, on Home Assistant OS 18 with *Advanced SSH & Web Terminal* 24.2.1. No deploy was made.

- **A command sent over SSH is not root.** The app's documentation says the login is root. That holds
  for an interactive login only, whose `.zprofile` runs `sudo -i`. `ssh <host> <command>` stays the
  configured user (uid 1000, group `wheel`, passwordless `sudo`), and the Docker socket refuses it. The fixed Docker command of `ssh-haos` is therefore `sudo -n docker`. It gives nobody more
  than Decision already states: whoever holds the key controls the machine.
- Question 1 is settled: `s6-svstat` answers in the Core container at the same service path.
- Question 2 is settled: `sudo` resolves `docker` through its own `secure_path`, to
  `/usr/local/bin/docker`, where the app's wrapper is. Both forms of the Protection mode failure stay recognised. Neither was provoked.
- Question 3 is settled: arguments with spaces, quotes and `$` arrive unchanged through `zsh`.

`check-target` and `snapshot` pass there. The field test still lacks `--apply`, `verify` and
`rollback`.

## Amendment 2 (2026-12-24): the field test

On the same system (Home Assistant OS 18.4, Core 2026.12.3), with the owner's go-ahead and a fresh
full backup, the component `weather` 0.5.0:

| step | result |
|---|---|
| `deploy --plan`, `--apply` | 11 files copied, `check_config` 0 errors, restarted, under a minute |
| `verify` | `verified` |
| `rollback` | 1 file restored, 11 removed, restarted through Home Assistant's action, about half a minute |
| `verify` against the snapshot from before | entities, log and the rest `ok`; **`FAIL` on notices**, below |
| `--apply` again, same plan hash | `verified` |

After the rollback `configuration.yaml` was byte-identical to the original and every added file was gone.

- **`verify` fails on notices after a rollback that changes which notice kinds are installed.** It
  checks the running kinds against the index the repository renders, not against the baseline
  (SPEC-077), and the repository still has the newer state. Observed here; the code does not look at
  the target kind, so the same is inferred for the others. The rollback was right and the message (`deploy`)
  misleads. Not changed here: `verify` is its own surface.
- A rolled-back component's entities stay in the entity registry as `unavailable`, as after any
  removed package. The second deploy took them up again under the same ids.

Not tried: a failing `check_config` with its automatic restore, a restart that never comes back,
Protection mode on, any other component. The docs therefore say "tested in one home with one
component".

**Website: deferred.** The website still says Home Assistant OS is not supported
(`website/src/app/get-started/page.tsx`, `website/src/lib/install.ts`, asserted by
`website/e2e/framework.spec.ts`). A separate pull request changes it after this one merges.
