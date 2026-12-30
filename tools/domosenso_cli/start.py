"""Start in a selected project, with optional local hook wiring (SPEC-122)."""
from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
import shlex
import shutil
import subprocess
import sys
import tomllib

from agent_workspace import WorkspaceError, git, guidance, workspace

from .errors import DomosensoError
from .home import HOME_FILE, HomeConfig
from .lock import LOCK_FILE
from .onboarding import describe, discover

TOOLS = Path(__file__).resolve().parents[1]
SETTINGS = {"codex": ".codex/hooks.json", "claude": ".claude/settings.json"}
# Only the exact SPEC-122 distribution may be upgraded after confirmation.
PREVIOUS_GUARD = "7840a3bac4a0d28176945bf62b7f8b78e7188c8da243427540f9acb4ffb34297"
ONBOARD = ("Use the onboard-home skill. Discover existing projects first. Offer a demo, a new home or "
           "an existing installation. Ask where to keep a private project. Use init --onboard only "
           "for a new project. Preserve local changes and stop before deployment.")
RESUME = ("Read this project's instructions, docs/HOME.md if present, the declaration and lock. "
          "Check the declared catalog's rules and relevant skills before planning. "
          "Resume this home, preserve local changes and stop before deployment.")


def add_arguments(parser):
    parser.add_argument("--agent", choices=SETTINGS)
    parser.add_argument("--check", action="store_true", help="inspect only, without starting a client")
    parser.add_argument("--setup-hooks", action="store_true", help="offer project hooks here and exit")


def choose(label, choices):
    if label == "client" and len(choices) == 1:
        return choices[0]
    for number, name in enumerate(choices, 1):
        print(number, name)
    answer = input(f"Choose {label} by number: ").strip()
    if answer not in map(str, range(1, len(choices) + 1)):
        raise DomosensoError(f"select a listed {label}")
    return choices[int(answer) - 1]


def confirm(prompt):
    return input(prompt + " [y/N] ").strip().lower() in ("y", "yes")


def kind(root):
    if (root / HOME_FILE).exists() or (root / LOCK_FILE).exists():
        return "home"
    if (root / "tools/agent-session.py").is_file() and (root / "tools/agent_workspace.py").is_file():
        return "catalog"
    return "repository" if (root / ".git").exists() else "parent"


def projects(root):
    rows = {r["directory"]: r for r in discover(root)}
    for path in sorted(root.iterdir()):
        if path.name.startswith(".") or path.is_symlink() or not (path / ".git").exists():
            continue
        rows.setdefault(path.name, {"directory": path.name, "status": kind(path)})
    return list(rows.values())


def hook_plan(root, scope):
    """Validate both clients before writing anything. Retain all unrelated settings."""
    global_dirs = {(Path.home() / name).resolve() for name in (".codex", ".claude")}
    global_dirs.update(Path(os.environ[key]).resolve() for key in ("CODEX_HOME", "CLAUDE_CONFIG_DIR")
                       if os.environ.get(key))
    for name in (*SETTINGS.values(), ".codex/config.toml"):
        path = root / name
        for folder in global_dirs:
            personal = folder / path.name
            if personal.resolve() == path or (path.exists() and personal.is_file() and path.samefile(personal)):
                raise DomosensoError("select a dedicated project directory outside global client settings")
    parent = scope == "parent"
    changes = {}
    script = root / ".ai/agent_workspace.py"
    for folder in (".codex", ".claude", ".ai"):
        path = root / folder
        if path.is_symlink() or (path.exists() and not path.is_dir()):
            raise DomosensoError(f"review the existing {folder} before installing workspace hooks")
    if scope != "catalog":
        if script.is_symlink():
            raise DomosensoError("review .ai symlinks before installing workspace hooks")
        source = (TOOLS / "agent_workspace.py").read_bytes()
        original = script.read_bytes() if script.exists() else None
        if original != source:
            if original is not None and hashlib.sha256(original).hexdigest() != PREVIOUS_GUARD:
                raise DomosensoError("review and reconcile the existing .ai/agent_workspace.py manually")
            changes[script] = (original, source)
    config = root / ".codex/config.toml"
    if config.is_symlink():
        raise DomosensoError("review .codex symlinks before installing workspace hooks")
    original = config.read_bytes() if config.exists() else None
    try:
        settings = tomllib.loads((original or b"").decode())
        if "features" not in settings:
            changes[config] = (original, (original or b"") + b"\n[features]\nhooks = true\n")
        elif not isinstance(settings["features"], dict) or settings["features"].get("hooks") is not True:
            raise DomosensoError("review .codex/config.toml and enable features.hooks explicitly")
    except ValueError as exc:
        raise DomosensoError("check the existing .codex/config.toml") from exc
    for client, name in SETTINGS.items():
        path = root / name
        error = f"review {name} and integrate the workspace hooks manually"
        if path.is_symlink():
            raise DomosensoError(error)
        try:
            original = path.read_bytes() if path.exists() else None
            settings = json.loads(original) if original is not None else {}
            if not isinstance(settings, dict) or settings.get("disableAllHooks"):
                raise DomosensoError(error)
            hooks = settings.setdefault("hooks", {})
            if not isinstance(hooks, dict):
                raise DomosensoError(error)
            location = "tools" if scope == "catalog" else ".ai"
            command = (f"python3 {shlex.quote(str(script))} parent" if parent else
                       f'python3 "$(git rev-parse --show-toplevel)/{location}/agent_workspace.py" hook --client {client}')
            group = {"hooks": [{"type": "command", "command": command, "timeout": 10}]}
            for event in ("SessionStart", "PreToolUse"):
                groups = hooks.setdefault(event, [])
                if not isinstance(groups, list) or not all(
                        isinstance(g, dict) and isinstance(g.get("hooks"), list) for g in groups):
                    raise DomosensoError(error)
                ours = [g for g in groups if "agent_workspace.py" in json.dumps(g)]
                if ours and ours != [group]:
                    raise DomosensoError(error)
                if not ours:
                    groups.append(group)
                    changes[path] = (original, (json.dumps(settings, indent=2, ensure_ascii=False) + "\n").encode())
        except (ValueError, OSError) as exc:
            raise DomosensoError(error) from exc
    return changes


def offer_hooks(root, scope, changes, rep):
    if not changes:
        return
    rep.line("project", str(root), "only. SessionStart and PreToolUse for Codex and Claude Code.")
    for path in changes:
        rep.line("update" if path.exists() else "create", str(path.relative_to(root)))
    if confirm("Install project hooks? Review trust separately in each client."):
        if kind(root) != scope or hook_plan(root, scope) != changes:
            raise DomosensoError("project settings changed during confirmation. Review and retry setup")
        for path, (_, data) in changes.items():
            path.parent.mkdir(exist_ok=True)
            path.write_bytes(data)
    else:
        rep.line("skipped", "Project hooks remain unverified.")


def prepare(root, scope, agent):
    if (root / ".git").is_file():
        if workspace(root)[0] != root:
            raise DomosensoError("open the selected worktree root")
        return root
    if not (root / ".git").is_dir():
        raise DomosensoError("select a Git project or its named linked worktree with --home")
    head = git(root, "rev-parse", "--verify", "HEAD")
    if scope == "catalog":
        destination = root / ".worktrees" / f"{agent}-home-setup"
        message = f"Prepare {destination} at {head}?"
    else:
        destination = root.with_name(f"{root.name}-{agent}-task")
        message = f"Prepare {destination} on {agent}/task at {head}?"
    if destination.exists():
        raise DomosensoError(f"check ownership and resume explicitly with --home {destination} start")
    if not confirm(message):
        raise DomosensoError("cancelled. Select your own named worktree with --home")
    if git(root, "status", "--porcelain"):
        raise DomosensoError("primary checkout has changes. Select your existing task worktree with --home")
    if scope == "catalog":
        # Always run the launcher from the trusted CLI installation.
        subprocess.run([sys.executable, str(TOOLS / "agent-session.py"), agent, "home-setup",
                        "--base", head, "--prepare-only", "--keep-git-config"], cwd=root, check=True)
    else:
        git(root, "worktree", "add", "-b", f"{agent}/task", str(destination), head, timeout=120)
    workspace(destination)
    return destination


def inspect_project(root, scope, rep, *, inspect_hooks=True):
    if scope == "home":
        row = describe(root)
        if row["status"] != "declared":
            raise DomosensoError("check domosenso.yaml and domosenso.lock before resuming the home")
        source = HomeConfig.load(root).catalog_source()
        if isinstance(source, Path) and not (source / "tools/domosenso_cli").is_dir():
            raise DomosensoError("restore the local catalog declared in domosenso.yaml")
        rep.extra.update(id=row["id"], catalog="local" if isinstance(source, Path) else "remote")
        rep.line("home", row["id"], "catalog", rep.extra["catalog"])
    if scope != "parent":
        files, _, _ = guidance(root, "codex", [root])
        guidance(root, "claude", [root])
        rules = [name for name in files if not name.endswith("/SKILL.md")]
        rep.line("instructions", *rules or ["missing; check project documentation before planning"])
        rep.extra["instructions"] = rules
        if (root / ".git").is_file():
            rep.line("worktree", str(root), workspace(root)[1])
            first = git(root, "worktree", "list", "--porcelain", "-z").split("\0", 1)[0]
            primary = Path(first.removeprefix("worktree "))
            definition = Path(SETTINGS["codex"])
            matches = all(p.is_file() and not p.is_symlink() for p in (primary / definition, root / definition))
            matches = matches and (primary / definition).read_bytes() == (root / definition).read_bytes()
            rep.extra["primary_codex_matches"] = matches
            if not matches and any((p / definition).exists() for p in (root, primary)):
                rep.line("warning", "Codex may load hooks from the primary checkout. Review both before trusting.")
        elif not (root / ".git").is_dir():
            raise DomosensoError("select the named Git worktree for this project")
    if not inspect_hooks:
        return {}
    changes = hook_plan(root, scope)
    rep.extra["hook_files"] = {
        agent: root / name not in changes and root / ".ai/agent_workspace.py" not in changes
        and (agent != "codex" or root / ".codex/config.toml" not in changes)
        for agent, name in SETTINGS.items()
    }
    for agent, present in rep.extra["hook_files"].items():
        rep.line(agent, "hook files present" if present else "hook setup available")
    if scope == "catalog" and changes:
        raise DomosensoError("restore the catalog's tracked project hooks from a trusted revision")
    return changes


def run(args, rep):
    root = args.home
    check = args.check or args.json
    clients = [name for name in SETTINGS if shutil.which(name)]
    scope = kind(root)
    rep.extra.update(kind=scope, clients=clients, session="unverified", guard="unverified")
    rep.line(scope, "clients", *clients or ["none"])
    rep.line("unverified", "Check SessionStart and test the guard in the current client after reviewing trust.")
    try:
        if not root.is_dir():
            return rep.fail("select an existing project directory with --home")
        if scope == "parent":
            rows = projects(root)
            rep.extra["projects"] = rows
            for row in rows:
                rep.line("project", row["directory"], row.get("id") or "-", row["status"])
            if not rows:
                return rep.fail("select a catalog, home or workspace containing projects with --home")
            if any(row["status"] == "duplicate" for row in rows) and not args.setup_hooks:
                return rep.fail("duplicate home IDs. Verify ownership and select the intended worktree with --home")
        if not args.setup_hooks and (not clients or args.agent and args.agent not in clients):
            return rep.fail("install the requested client or select an installed Codex or Claude Code CLI")
        if scope == "parent" and not check and not args.setup_hooks:
            rep.line("select", "Only choose a project you trust to run its Git configuration.")
            root /= choose("project", [row["directory"] for row in rows])
            scope = kind(root)
        changes = inspect_project(root, scope, rep, inspect_hooks=check or args.setup_hooks)
        if check:
            return rep.ok()
        if args.setup_hooks:
            if scope != "parent" and scope != "catalog":
                workspace(root)
            offer_hooks(root, scope, changes, rep)
            return rep.ok()
        agent = args.agent or choose("client", clients)
        work = prepare(root, scope, agent)
        if work != root:
            inspect_project(work, scope, rep, inspect_hooks=False)
        prompt = {"catalog": ONBOARD, "home": RESUME}.get(scope, "Read this project's rules and skills before planning.")
        if scope in ("home", "catalog"):
            task = "onboard-home" if scope == "catalog" else "resume-home"
            command = shlex.join([sys.executable, "-I", "-m", "domosenso_cli.main", "context",
                                  "--task", task, "--agent", agent])
            prompt = (f"First read the rules and skills with domosenso context. Run {command} in this worktree. "
                      "For edits choose the actual workflow and use the key from SessionStart if available. " + prompt)
        rep.line("open", str(work), "Review project trust. Existing hooks keep their settings.")
        binary = Path(shutil.which(agent)).absolute()
        subprocess.run([str(binary), prompt], cwd=work, check=True)
        return rep.ok()
    except EOFError:
        return rep.fail("use an interactive terminal for setup or use start --check")
    except (WorkspaceError, OSError, subprocess.SubprocessError) as exc:
        return rep.fail(str(exc))
