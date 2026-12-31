"""Private project discovery and first-session setup (SPEC-120)."""

from __future__ import annotations

import subprocess
from collections import defaultdict
from datetime import UTC, datetime
from pathlib import Path

from .catalog import is_url
from .errors import DomosensoError
from .home import HOME_FILE, SSH_HAOS, HomeConfig
from .inspect import read
from .lock import LOCK_FILE, Lock
from .private import config_home
from .schema import SCHEMAS


def add_arguments(parser):
    parser.add_argument("--root", type=Path, help="directory containing home projects (default: current directory)")


def describe(root):
    git = root / ".git"
    checkout = "primary" if git.is_dir() else "linked" if git.is_file() else "directory"
    row = {"directory": root.name, "id": None, "status": "incomplete", "checkout": checkout}
    try:
        for name in (HOME_FILE, LOCK_FILE):
            path = root / name
            if path.is_symlink() or not path.is_file():
                return row
            if path.stat().st_size > 8 * 1024**2:
                return {**row, "status": "invalid"}
            if name == HOME_FILE:
                row["id"] = HomeConfig.load(root).id
        Lock.load(root)
    except (DomosensoError, OSError, ValueError, TypeError, RecursionError):
        # Validation errors can contain private config values.
        return {**row, "status": "invalid"}
    if row["id"]:
        row["status"] = "declared"
    return row


def _same_repository(root, rows):
    """Only registered checkouts of one repository can share a home id."""
    from agent_workspace import WorkspaceError, git

    paths = {root.resolve() / row["directory"] for row in rows}
    if any(row["status"] != "declared" for row in rows):
        return False
    repositories = set()
    try:
        for path in paths:
            marker = path / ".git"
            if marker.is_symlink() or not marker.exists():
                return False
            # A stale registration can survive a checkout being replaced by a copy.
            # Verify Git's return pointer, including relative worktree paths.
            own = Path(git(path, "rev-parse", "--absolute-git-dir")).resolve()
            common = Path(git(path, "rev-parse", "--path-format=absolute", "--git-common-dir")).resolve()
            if marker.is_file():
                backlink = own / "gitdir"
                if not backlink.is_file() or backlink.is_symlink() or backlink.stat().st_size > 8192:
                    return False
                if (own / backlink.read_text().rstrip("\n")).resolve() != marker:
                    return False
                if own.parent != common / "worktrees":
                    return False
            elif own != marker or own != common:
                return False
            repositories.add(common)
    except (OSError, ValueError, RuntimeError, WorkspaceError, subprocess.SubprocessError):
        # Path.resolve raises RuntimeError on symlink loops before Python 3.13.
        return False
    return len(repositories) == 1


def discover(root):
    homes = [
        describe(path)
        for path in sorted(root.iterdir())
        if not path.name.startswith(".")
        and not path.is_symlink()
        and path.is_dir()
        and (path / HOME_FILE).is_file()
    ]
    groups = defaultdict(list)
    for row in homes:
        if row["id"]:
            groups[row["id"]].append(row)
    for rows in groups.values():
        if len(rows) > 1 and not _same_repository(root, rows):
            for row in rows:
                row["status"] = "duplicate"
    return homes


def run(args, rep):
    root = args.root or args.home
    if not root.is_dir():
        return rep.fail("workspace directory required")
    homes = discover(root)
    for row in homes:
        rep.line("home", row["directory"], row["id"] or "-", row["status"], row["checkout"])
    rep.extra["homes"] = homes
    return rep.ok()


def handoff(profile, backup, snapshot):
    lines = [
        "# Home handoff",
        "",
        f"Initial profile: {profile}. Prepared on {datetime.now(UTC).date()} UTC.",
        "Check the actual backend, client, current journal and local changes on every return.",
        "Only domosenso.yaml declares targets. Confirm identity before using any target.",
        "",
    ]
    if backup is not None:
        report = read(backup, snapshot)
        # Never pass free text from an archive into agent instructions.
        lines.extend(
            [
                "## Offline adoption",
                "Evidence: HA copy plus operator-supplied snapshot." if snapshot else "Evidence: HA copy.",
                "",
                "This is a copy. No live verification, deployment target or managed components were inferred.",
                f"HA version: {report['ha_version'] or 'unknown'}.",
                f"Dashboards: {len(report['dashboards'])}. Frame endpoints: {len(report['endpoints'])}.",
                f"Bound sources: {len(report['sources'])}. Unresolved checks: {len(report['unknown'])}.",
                f"Local or modified modules: {sum(m['origin'] in ('local', 'modified') for m in report['modules'].values())}.",
                "Review the full private inspection and preserve local modules, dashboards and bindings.",
                "Reconcile inputs and compare equivalent copies before taking ownership of any files.",
                "",
            ]
        )
    lines.extend(
        [
            "## Owner and agent notes",
            "",
            "Record the goal, client, dated evidence, gaps and next agreed step here. Keep secrets outside Git.",
            "",
        ]
    )
    return "\n".join(lines)


def prepare(args, home_id, target):
    from agent_workspace import WorkspaceError, workspace

    root = args.home
    source = SCHEMAS.parent
    try:
        worktree, _ = workspace(root)
    except WorkspaceError as exc:
        raise DomosensoError(str(exc)) from exc
    inside_catalog = not is_url(args.catalog) and root.is_relative_to((root / args.catalog).resolve())
    if (
        worktree != root
        or root.is_relative_to(source)
        or inside_catalog
        or any(p.name != ".git" for p in root.iterdir())
    ):
        raise DomosensoError(
            "use an empty linked home worktree outside the catalog; resume existing homes with status"
        )
    private = config_home() / "domosenso/homes" / home_id
    if private.is_symlink() or private.exists() and (not private.is_dir() or any(private.iterdir())):
        raise DomosensoError("private folder in use; resume that home or choose a separate --id")
    if target:
        expected = "haos" if target["kind"] == SSH_HAOS else "container"
        if args.backup or args.onboard != expected:
            raise DomosensoError("target incompatible with offline adoption or home profile")
    template = source / "examples/home-template"
    files = {f: (template / f).read_text() for f in ("AGENTS.md", "CLAUDE.md", ".gitignore")}
    files["AGENTS.md"] = files["AGENTS.md"].replace("<home name>", home_id)
    files["docs/HOME.md"] = handoff(args.onboard, args.backup, args.snapshot)
    return files


def install(root, files, rep):
    from home_workflow import WorkflowError, install_workflow

    try:
        result = install_workflow(root, SCHEMAS.parent)
    except WorkflowError as exc:
        raise DomosensoError(str(exc)) from exc
    for name, content in files.items():
        with (root / name).open("x", encoding="utf-8") as file:
            file.write(content)
        rep.line("write", name)
    rep.line("workflow", str(len(result["changed"])), "files")
