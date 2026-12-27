# Commands

The tools of this repository, the `domosenso` command a home runs, and the renderer. `AGENTS.md`
names the ones used every day; the detail is here. Output lines and command lines are a STABLE
surface: [COMPATIBILITY.md](COMPATIBILITY.md).

## Repository tools

Run everything from the repository root. Dependencies: `uv sync`, `npm install` (node 22 or newer),
Docker for `ha-check`.

```bash
uv run tools/catalog_check.py --strict          # manifests, artifact paths, translations, devices, scenes
uv run tools/domosenso_render.py components/<id> --inputs <inputs.yaml> --out <dir> [--lang en,de,pl] [--stamp]
uv run tools/domosenso_install.py components/<id> --config <config dir> [--dry-run]   # cards, shell, themes
tools/ha-check.sh <id>                          # check_config on a fresh home with the component
tools/esphome-check.sh <id> [compile <file>...] # ESPHome config (and compile) of the demo device files
uv run tools/agents_check.py                    # AGENTS.md budget, CLAUDE.md, skills
uv run tools/install_skills.py [--check]        # skill links for every agent
uv run tools/issue_check.py <draft.md | --issue n>  # an issue against docs/ISSUES.md
uv run tools/release_status.py [--hold <id>]    # components on main waiting for a tag or the website
uv run tools/publish_release.py <id>            # the website's mechanical update for the newest tag
uv run tools/catalog_index.py [--check]         # the Ramka's catalog index (shell/domosenso_catalog.json)
uv run tools/category_index.py [--check]        # the floor plan's lib/categories.json
uv run tools/make_demo_media.py                 # regenerates examples/demo-home/media/
uv run tools/radar_map.py <new.webp> --screen <id> --inputs <home>/domosenso/ramka.inputs.yaml  # the map under Ramka's rain radar
python3 tools/ci_scope.py --commit              # the tests of the current edits, before committing
python3 tools/ci_scope.py                       # the tests of the reviewed branch before the PR, see CHECKS.md
python3 tools/affected_tests.py <path>...       # the tests that belong to these files
python3 tools/queue_run.py -- <command>         # runs a heavy command when no other session runs one
tools/check-all.sh                              # everything
```

## The `domosenso` command

It installs, renders, deploys and compares a home from a home repository
(its `AGENTS.md` starts from `examples/home-template/AGENTS.md`). From the home's root:
`uv run --project <catalog checkout> domosenso <command>`. Every command prints one line per action
and ends with `ok` or `FAIL <reason>` (`--json`: one document described by
`schemas/report.schema.json`); the lines are STABLE
(`docs/COMPATIBILITY.md`). Specified in `.ai/specs/SPEC-002-*`.

- `init`, `add <id>@<version>`, `adopt <id>@<version>`: start a home, add a component at a tag (with
  its instance files: ESPHome device files, the files of its container services; SPEC-015), take
  over files rendered by hand. `render [<id>]`, `update <id> [--to <version>]`, `status`: managed
  files from the lock (the catalog is read at a tag, never the working tree; `--catalog-dev <path>`
  renders a working tree, stamps get `-dirty`, its files and resources go to `.domosenso/dev-render.json` for `deploy`
  until a render from the tag). Each of them also writes `packages/domosenso.yaml`, the inventory sensor
  `sensor.domosenso_components` (SPEC-023).
- `init --target <name> [--host <user@host>] [--docker <command>] --container <name> --config <dir>
  --url <url> --token-file <file>`: writes a first target into `domosenso.yaml` and tests it. On
  Home Assistant OS: `--kind ssh-haos --host <user@host> --url <url> --token-file <file>` (SPEC-098;
  [what it needs](getting-started.md#home-assistant-os)).
  `check-target <target>`: tests a target read-only (API, ssh, the config folder, docker) and prints
  the `sudoers` or `docker:` line to fix a refusal; it does not rewrite the URL in `domosenso.yaml`
  (SPEC-055).
- `deploy <target> --plan | --apply`, `rollback <target>`: copy the home to a target declared in
  `domosenso.yaml` (`local-docker` staging, `ssh-docker` or `ssh-haos` production), `check_config`, restart,
  Lovelace resources; an `orphan` blocks `--apply`. A component that needs a newer Home Assistant than
  the target's prints `requires-ha` and stops `--apply` (`FAIL Home Assistant too old: <id>`,
  SPEC-081): update Home Assistant, or keep the older component by restoring `domosenso.lock` and the
  component's files from git (`update` does not go back). In a home with an `ssh-haos` target a component
  that does not list `haos` under `host.installs` prints `not-for-haos` and stops `add`, `update` and
  `--apply` (SPEC-098). `deploy production` refuses `dev-render` files unless
  `--apply --allow-dirty --confirm <hash>` of the plan read (SPEC-019).
- `snapshot <target>`, `compare <a> <b>`, `verify <target> --baseline <snapshot>`: record a running
  home, compare two snapshots against `domosenso/equivalence.yaml`, check a target after a change
  against `domosenso/silent.yaml`. After a `rollback`, `verify` checks the notices against the index put
  back on the target, not the one the repository renders (SPEC-077); run it from the checkout that
  rolled back. The same holds after a `deploy` that failed and restored the target. Until the next
  deploy it does not report that a newer render is not deployed; `deploy --plan` shows that.
- `history <target> --plan | --apply [--cost <cost>=<counter> --prices <file>] [--confirm <hash>]`: gives a
  component's new sensors the long-term statistics of the readings they replace, for the time before their own first
  hour (SPEC-100). There is no undo but a backup.
- `recommend [--catalog <path or URL>] [--from-ha <target or URL> [--token-file <file>]] --have <device
  ids or kinds>`: which components the devices satisfy, read at their newest tags; `--from-ha` scans a
  running Home Assistant read-only and matches its devices by the rules in `devices/` and `kinds/` at
  the catalog's HEAD; runs before `init` too (SPEC-009, SPEC-010).
- `discover --from-ha <target or URL> [--token-file <file>] [--domain <domain>...]`: what Home Assistant
  discovered on the network and has set up, and whether it has the integrations named (read-only,
  SPEC-011).
- `probe <target> --install | --read | --remove`: a temporary page a wall tablet opens to report its
  viewport, pixel ratio and WebView (SPEC-011); install and remove write to Home Assistant.
- `http <target> --plan | --apply --confirm <hash> | --promote`: Home Assistant's HTTP settings for a
  reverse proxy, which since 2026.9 are not YAML (SPEC-012); apply and promote write.

Tests of the command: `tests/test_cli_*.py`. Changing a command line, an output line or a file format
is a change to a STABLE surface (spec first).

## Renderer

`templates/**/*.j2`; `*.lang.yaml.j2` renders once per language to `<name>.<lang>.yaml`, a
dashboard in a home: `dashboards/<id>.<lang>.yaml` for `dashboard`, else `dashboards/<name>.<lang>.yaml`.
Delimiters are `[[ ... ]]`, `[% ... %]`, `[# ... #]`, so Home Assistant's own `{{ }}` and `{% %}`
pass through untouched; `[[ ]]` still substitutes inside them. Globals `t(key)`, `inputs`, `lang`,
`component` (`id`, `version`);
filter `yaml` (a YAML-safe scalar). Inputs are `StrictUndefined`: a missing input is an error naming
it; an input set to `null` counts as absent. A nested YAML flow list needs spaces, `[ [ 80 ] ]`.
`templates/instance/**.j2` is the home's own layer: `domosenso add` renders it once (never overwrites) and the lock records it as `instance`.

## What each step of `check-all.sh` checks

| step | checks | a failure means |
|---|---|---|
| `agents_check` | AGENTS.md ≤ 32,768 bytes, CLAUDE.md is `@AGENTS.md`, skill front matter, skill links | this file grew past the budget (move detail into docs or a skill), or a skill is malformed or not linked (`uv run tools/install_skills.py`) |
| `pytest` | the tools, the catalog's data (scenes, demo states, media sources), the privacy scan | a tool regressed, catalog data disagrees with itself, or a household word is in the repository |
| `npm test` | every card: rendering, translations per language, no literals | a card regressed or a string is not translated |
| `catalog_check --strict` | manifests against the schema, artifact paths, translation completeness, scene and device references | `--strict` makes a key missing in `de` or `pl` fail as well |
| `ha-check <id>` | renders the component from `examples/demo-home/inputs/<id>.yaml`, installs it into a fresh minimal config and runs `check_config` in the `homeassistant/home-assistant:2026.12.2` image | the line `fresh: N errors (K from blueprint log lines)` is above 0; read the `error [...]` lines |
| `esphome-check <id>` | the demo home's device files against a throwaway git remote tagged `<id>/<version>`, and the factory image, with `esphome config` | a `config FAIL` line names the file and its output |
