"""SPEC-123. Real CLI, fresh homes, two hook protocols and the optional Git gate."""
import json
import os
import shlex
import shutil
import subprocess
from pathlib import Path

import pytest

from test_agent_workspace import ROOT, git, records, repo, session_record  # noqa: F401
from test_cli_onboarding import cli, fresh, setup  # noqa: F401
from test_cli_start import clients, start  # noqa: F401


def context(capsys, work, *args, task="notes", fail=False):
    return cli(capsys, "--home", work, "context", "--task", task, *args, fail=fail)


def session(work, client="codex", name="first"):
    message = session_record(work, client, name)["hookSpecificOutput"]["additionalContext"]
    return message.split("context --session ")[1].split()[0]


def edit(work, target, client="codex", name="first"):
    settings = ".codex/hooks.json" if client == "codex" else ".claude/settings.json"
    commands = json.loads((work / settings).read_text())["hooks"]["PreToolUse"]
    command = commands[-1]["hooks"][0]["command"]
    payload = dict(cwd=str(work), session_id=name, hook_event_name="PreToolUse",
                   tool_name="apply_patch" if client == "codex" else "Write",
                   tool_input={"input": f"*** Begin Patch\n*** Add File: {target}\n*** End Patch"}
                   if client == "codex" else {"file_path": str(target)})
    result = subprocess.run(command, cwd=work, shell=True, check=True, input=json.dumps(payload),
                            capture_output=True, text=True)
    return json.loads(result.stdout).get("hookSpecificOutput", {}).get("permissionDecisionReason", "")


@pytest.mark.parametrize("agent", ["codex", "claude"])
def test_default_start_and_explicit_protection(fresh, clients, capsys, monkeypatch, agent):
    setup(capsys, fresh)
    lock = (fresh / "domosenso.lock").read_bytes()
    assert start(monkeypatch, fresh, options=("--agent", agent)) == 0
    assert "domosenso context" in clients.read_text()
    command = clients.read_text().split("Run ", 1)[1].split(" in this worktree.", 1)[0]
    read = subprocess.run([*shlex.split(command), "--json"], cwd=fresh, text=True, capture_output=True)
    assert read.returncode == 0, read.stderr
    assert ["file", "docs/HOME.md"] in json.loads(read.stdout)["lines"]
    directory = ".claude" if agent == "claude" else ".agents"
    assert f"{directory}/skills/stage-home-update/SKILL.md" in read.stdout
    capsys.readouterr()
    docs = context(capsys, fresh, task="stage-home-update")
    assert ["mode", "read-only", "task/setup"] in docs["lines"]
    assert ["file", "docs/HOME.md"] in docs["lines"]
    assert ["file", "AGENTS.md"] in docs["lines"]
    assert any(line[0] == "content" and "# stage-home-update" in line[1] for line in docs["lines"])
    assert not records(fresh).exists()
    for path in (".codex/hooks.json", ".claude/settings.json", ".ai/agent_workspace.py"):
        assert not (fresh / path).exists()
    assert start(monkeypatch, fresh, "yes", options=("--setup-hooks",)) == 0
    capsys.readouterr()
    key = session(fresh, agent)
    startup = records(fresh) / f"session-{key}.json"
    original = startup.read_bytes()
    assert "domosenso context" in edit(fresh, "example", agent)
    context(capsys, fresh, task="stage-home-update")
    assert edit(fresh, "example", agent)
    context(capsys, fresh, "--session", key, task="stage-home-update")
    assert startup.read_bytes() == original
    receipt = fresh / ".domosenso/agent-context" / f"{key}.json"
    assert receipt.is_file() and git(fresh, "check-ignore", str(receipt))
    assert edit(fresh, receipt, agent)
    assert not edit(fresh, "example", agent)
    assert edit(fresh, "example", agent, "other")
    assert edit(fresh, "example", "claude" if agent == "codex" else "codex")
    skill = fresh / ".ai/skills/stage-home-update/SKILL.md"
    skill.write_text(skill.read_text() + "\nRevision\n")
    assert "changed rules" in edit(fresh, "example", agent)
    assert "changed rules" in edit(fresh, "example", agent)
    assert (fresh / "domosenso.lock").read_bytes() == lock


def test_context_refuses_bad_choice_and_foreign_session(fresh, capsys, monkeypatch):
    setup(capsys, fresh)
    assert start(monkeypatch, fresh, "yes", options=("--setup-hooks",)) == 0
    capsys.readouterr()
    key = session(fresh)
    opts = ["--session", key]
    context(capsys, fresh, *opts, "--agent", "claude", task="resume-home", fail=True)
    for args in ([], ["--skill", "missing", "--reason", "demo"], ["--no-skill"],
                 ["--skill", "check-home-upgrades"], ["--path", "../out"],
                 ["--path", ".git/config"], ["--path", "out", "--no-skill"]):
        context(capsys, fresh, *opts, *args, fail=True)
    for invalid in ("latest", "../head", "0" * 64):
        context(capsys, fresh, "--session", invalid, task="stage-home-update", fail=True)
    context(capsys, fresh, *opts, "--no-skill", "--reason", "notes", task="stage-home-update", fail=True)
    assert not (fresh / ".domosenso/agent-context").exists()
    context(capsys, fresh, *opts, "--no-skill", "--reason", "notes only")
    session(fresh)
    assert "domosenso context" in edit(fresh, "sample")
    receipt = fresh / ".domosenso/agent-context" / f"{key}.json"
    receipt.unlink()
    receipt.symlink_to(fresh / "AGENTS.md")
    context(capsys, fresh, *opts, "--no-skill", "--reason", "notes only", fail=True)
    assert "Unsafe context" in edit(fresh, "sample")
    git(fresh, "switch", "-c", "another")
    context(capsys, fresh, *opts, task="stage-home-update", fail=True)


def test_catalog_paths_require_checks(repo, capsys):
    _, work = repo
    key = session(work)
    context(capsys, work, "--session", key, "--no-skill", "--reason", "notes only")
    for path in ("devices/a.yaml", "kinds/a.yaml", "categories/a.yaml", "website/src/a.tsx",
                 "quantities/a.yaml", "packages/a.js", "scenes/a.yaml", "examples/a.yaml",
                 "branding/generate.py", ".codex/hooks.json", ".claude/settings.json"):
        assert "Missing skills: check" in edit(work, path)
        context(capsys, work, "--path", path, "--no-skill", "--reason", "notes only", fail=True)


def test_component_requires_spec_and_skill(repo, capsys):
    primary, work = repo
    for folder in (".ai/skills", ".agents/skills"):
        shutil.copytree(ROOT / folder, work / folder, symlinks=True)
    path = "components/garden-valve/component.yaml"
    key = session(work)
    args = ["--session", key, "--path", path]
    context(capsys, work, "--session", key, "--no-skill", "--reason", "notes")
    for candidate in (path, "COMPONENTS/garden-valve/component.yaml"):
        assert "new-component" in edit(work, candidate)
        context(capsys, work, "--path", candidate, "--no-skill", "--reason", "notes", fail=True)
    assert edit(work, ".GIT/config")
    assert edit(work, ".DOMOSENSO/agent-context/receipt.json")
    assert "--spec" in context(capsys, work, *args, fail=True)["reason"]
    spec = ".ai/specs/SPEC-999-valve.md"
    file = work / spec
    file.parent.mkdir()
    context(capsys, work, "--session", key, "--path", spec)
    assert not edit(work, spec)
    assert edit(work, path)
    for text in ("Status: draft\nComponent: garden-valve", "Status: approved\nComponent: other-garden-valve",
                 "Status: approved\nKeep the garden-valve out of scope."):
        file.write_text(text)
        context(capsys, work, *args, "--spec", spec, fail=True)
    file.write_text("Status: approved 2026-01-01\nComponent: garden-valve\n")
    info = context(capsys, work, *args, "--spec", spec)
    assert ["skills", "check", "new-component"] in info["lines"]
    assert not edit(work, path)
    assert edit(work, "components/other/component.yaml")
    file.write_text("Status: draft\n")
    assert "Spec changed" in edit(work, path)
    file.unlink()
    file.symlink_to(primary / "AGENTS.md")
    context(capsys, work, *args, "--spec", spec, fail=True)


def test_prepared_catalog_commit_runs_scope(repo, capsys, tmp_path, monkeypatch):
    root, work = repo
    git(root, "config", "core.hooksPath", ".githooks")
    key = session(work)
    context(capsys, work, "--session", key, "--no-skill", "--reason", "notes")
    uv = tmp_path / "uv"
    uv.write_text('#!/bin/sh\necho "$@" > "$LOG"\nexit "$CODE"\n')
    uv.chmod(0o755)
    log = tmp_path / "scope"
    monkeypatch.setenv("PATH", str(tmp_path) + os.pathsep + os.environ["PATH"])
    monkeypatch.setenv("LOG", str(log))
    monkeypatch.setenv("CODE", "1")
    (work / "notes").write_text("test")
    git(work, "add", "notes")
    head = git(work, "rev-parse", "HEAD")
    result = subprocess.run(["git", "commit", "-m", "blocked"], cwd=work, capture_output=True)
    assert result.returncode and git(work, "rev-parse", "HEAD") == head
    assert "tools/ci_scope.py --commit" in log.read_text()
    session_record(work, "codex", "first", "resume")
    assert "domosenso context" in edit(work, "notes")
    log.unlink()
    result = subprocess.run(["git", "commit", "-m", "after resume"], cwd=work, capture_output=True)
    assert result.returncode and git(work, "rev-parse", "HEAD") == head
    assert "tools/ci_scope.py --commit" in log.read_text()
    monkeypatch.setenv("CODE", "0")
    git(work, "commit", "-m", "allowed")
    monkeypatch.setenv("CODE", "1")
    session_record(work, "codex", "first", "resume")
    git(work, "commit", "--allow-empty", "-m", "new revision without preparation")
