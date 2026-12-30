"""Read task instructions, optionally preparing the current hooked session (SPEC-123)."""
from __future__ import annotations

import hashlib
import subprocess

from agent_workspace import (WorkspaceError, check_spec, context_path, current_session, edit_scope,
                             guidance, required_skills, workspace, write_record)


def add_arguments(parser):
    parser.add_argument("--task", required=True, help="task description or project workflow name")
    parser.add_argument("--agent", choices=("codex", "claude"), help="client for read-only skill discovery")
    parser.add_argument("--session", help="key from this client's SessionStart, omitted for read-only guidance")
    parser.add_argument("--path", action="append", default=[], help="planned file, repeat for nested instructions")
    choice = parser.add_mutually_exclusive_group()
    choice.add_argument("--skill", action="append", default=[], help="project skill name, repeat as needed")
    choice.add_argument("--no-skill", action="store_true", help="explicitly explain why no workflow applies")
    parser.add_argument("--reason", default="", help="why this selection fits")
    parser.add_argument("--spec", default="", help="approved catalog spec path for new-component")


def run(args, rep):
    root = args.home
    try:
        actual, branch = workspace(root)
        if actual != root:
            raise WorkspaceError("Select the linked worktree root with --home.")
        if not args.task.strip():
            raise WorkspaceError("Describe the task with --task.")
        client = args.agent or "codex"
        if args.session is not None:
            record = current_session(root, branch, args.session, args.agent)
            client = record["client"]
            if client not in ("codex", "claude"):
                raise WorkspaceError("Resume in Codex or Claude Code with the current project hooks.")
        folders, targets = edit_scope(root, root, args.path)
        files, rules, instructions = guidance(root, client, folders)
        skills = {name.split("/")[-2]: name for name in files if name.endswith("/SKILL.md")}
        required, components = required_skills(root, targets)
        task = args.task.strip().lower()
        if task in skills:
            required.add(task)
        chosen = set(args.skill)
        if args.no_skill and required:
            raise WorkspaceError("Required skills: " + ", ".join(sorted(required)))
        chosen.update(required)
        if chosen - skills.keys():
            raise WorkspaceError("Missing project skills: " + ", ".join(sorted(chosen - skills.keys())))
        reason = args.reason.strip()
        if (args.skill or args.no_skill) and not reason:
            raise WorkspaceError("Give --reason for the skill choice.")
        if args.session and not (chosen or args.no_skill):
            raise WorkspaceError("Choose --skill or --no-skill with --reason. " + instructions)
        if not reason and required:
            reason = "Required by the selected workflow or destination."
        digest = None
        if "new-component" in chosen:
            digest = check_spec(root, args.spec, components)
        elif args.spec:
            raise WorkspaceError("--spec requires new-component.")
        selected = sorted(chosen)
        documents = sorted(files.keys() & rules) + [skills[s] for s in selected]
        if not files.keys() & rules:
            raise WorkspaceError("Missing project instructions. Check the selected worktree.")
        if digest:
            documents.append(args.spec)
        rep.line("mode", "session" if args.session else "read-only", branch)
        rep.line("skills", *selected)
        if reason:
            rep.line("reason", reason)
        if not chosen and not args.no_skill:
            rep.line("available", instructions)
        for name in documents:
            data = (root / name).read_bytes()
            if hashlib.sha256(data).hexdigest() != files.get(name, digest):
                raise WorkspaceError("Guidance changed while loading. Retry context.")
            rep.line("file", name)
            rep.line("content", data.decode())
        if args.session:
            # A resume may have replaced this session while its rules were being read.
            if current_session(root, branch, args.session, client) != record:
                raise WorkspaceError("Session changed. Retry context after resume.")
            receipt = dict(startup=record["updated_at"], branch=branch, head=record["head"],
                           guidance=files, skills=selected,
                           spec=args.spec, spec_digest=digest,
                           choice=hashlib.sha256((args.task + "\0" + reason).encode()).hexdigest())
            write_record(context_path(root, record, create=True), receipt)
        return rep.ok()
    except (WorkspaceError, OSError, ValueError, subprocess.SubprocessError) as exc:
        return rep.fail(str(exc))
