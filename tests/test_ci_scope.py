"""The same conservative change selection protects local and hosted checks."""
import json
import subprocess
import sys
from pathlib import Path

import pytest
import yaml

import ci_scope as ci

ROOT = Path(__file__).resolve().parents[1]


@pytest.mark.parametrize("paths, expected", [
    (["docs/notes.md", "docs/design/demo/prototype.html"], "docs"),
    (["docs/design/demo/photos/test.jpg", "docs/design/demo/index.html"], "docs"),
    (["components/lights/UPGRADE.md"], "docs"),
    (["components/plants/README.md", "components/plants/templates/package.yaml.j2"], "plants"),
    (["components/plants/UPGRADE.md", "components/plants/component.yaml"], "full"),
    (["website/src/page.tsx", "website/content/publication.json"], "website"),
    ([".ai/skills/test/SKILL.md", ".claude/skills/test", ".agents/skills/test",
      "AGENTS.md", "tests/test_agents_check.py"], "agents"),
    (["components/plants/templates/package.yaml.j2", "tests/test_plants_render.py"], "plants"),
    (["components/ramka/cards/view.js"], "ramka"),
    (["components/lights/templates/room.yaml.j2"], "lights"),
    ([], "full"),
    (["website/src/page.tsx", "docs/history.md"], "full"),
    (["docs/notes.md", "tools/x.py"], "full"),
    (["components/plants/component.yaml"], "full"),
    (["components/ramka/notices.yaml"], "full"),
    (["components/ramka/cards/x.js", "components/lights/README.md"], "full"),
    (["components/watchdog/templates/package.yaml.j2"], "full"),
    ([".github/workflows/check.yml"], "full"),
    (["docs/runner.py"], "full"),
    ([".ai/skills/check/execute.sh"], "full"),
    (["tests/test_plants_render.py"], "full"),
    (["docs/one.md\ntools/other.py"], "full"),
])
def test_profiles(paths, expected):
    assert ci.classify(set(paths)) == expected


def git(*args):
    return subprocess.check_output(["git", *args], text=True).strip()


def select(env):
    return ci.classify(ci.changed_paths(env))


def test_local_includes_commits_index_worktree_untracked_and_rename_source(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    git("init", "-q", "-b", "main")
    git("config", "user.name", "test")
    git("config", "user.email", "test@example.com")
    Path("docs").mkdir()
    Path("source.py").touch()
    git("add", ".")
    git("commit", "-qm", "base")
    assert select({}) == "full"
    git("update-ref", "refs/remotes/origin/main", "HEAD")
    Path("docs/a.md").touch()
    assert select({}) == "docs"
    git("add", ".")
    assert select({}) == "docs"
    git("commit", "-qm", "documentation")
    assert select({}) == "docs"
    Path("source.py").write_text("changed")
    assert select({}) == "full"
    git("restore", "source.py")
    git("mv", "source.py", "docs/b.md")
    assert select({}) == "full"


@pytest.mark.parametrize("event", ["pull_request", "push", "merge_group"])
def test_event_uses_immutable_base_and_full_on_missing_or_untrusted_input(event, tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    git("init", "-q", "-b", "main")
    git("config", "user.name", "test")
    git("config", "user.email", "test@example.com")
    git("commit", "--allow-empty", "-qm", "base")
    base = git("rev-parse", "HEAD")
    Path("docs").mkdir()
    Path("docs/n.md").touch()
    git("add", ".")
    git("commit", "-qm", "documentation")
    payload = tmp_path / ".git/event.json"
    env = {"GITHUB_ACTIONS": "true", "GITHUB_EVENT_NAME": event, "GITHUB_EVENT_PATH": str(payload)}
    assert select(env) == "full"
    payload.write_text(json.dumps({"pull_request": {"base": {"sha": base}}, "before": base,
                                   "merge_group": {"base_sha": base}}))
    assert select(env) == "docs"
    for name in ("schedule", "workflow_dispatch", "other"):
        assert select(dict(env, GITHUB_EVENT_NAME=name)) == "full"
    payload.write_text('{"before":"--help"}')
    assert select(env) == "full"


@pytest.mark.parametrize("name,job", [("check", "framework"), ("website", "website")])
def test_required_workflows_keep_jobs_and_cancel_only_superseded_prs(name, job):
    data = yaml.safe_load((ROOT / f".github/workflows/{name}.yml").read_text())
    assert all(data[True][key] is None for key in ("pull_request", "merge_group"))
    assert "schedule" in data[True] and "workflow_dispatch" in data[True]
    assert "if" not in data["jobs"][job]
    concurrency = data["concurrency"]
    assert "github.event_name == 'pull_request'" in concurrency["cancel-in-progress"]
    assert all(key in concurrency["group"] for key in ("github.workflow", "pull_request.number", "github.run_id"))
    steps = data["jobs"][job]["steps"]
    assert any("ci_scope.py" in step.get("run", "") for step in steps)
    if job == "framework":
        proof = data["jobs"]["catalog-proof"]
        assert proof["needs"] == "framework" and "full" in proof["if"]
        assert proof["name"] == "full-catalog-${{ needs.framework.outputs.tree }}"
    else:
        assert "if" not in next(s for s in steps if "--verify-remote" in s.get("run", ""))
        for s in steps:
            if s.get("run", "").startswith(("npm ", "npx ")):
                assert "scope" in s["if"]


@pytest.mark.parametrize("scope", ["docs", "agents", "website"])
def test_content_runs_privacy_and_never_claims_full(scope, monkeypatch, capsys):
    calls = []
    monkeypatch.setattr(ci, "run", lambda *args, **kwargs: calls.append(" ".join(args)))
    ci.check(scope)
    assert any("test_catalog_content" in c for c in calls)
    assert any("agents_check.py" in c for c in calls)
    assert not any("check-all" in c or "ha-check" in c for c in calls)
    assert "partial" in capsys.readouterr().out


def test_successful_framework_output_uses_actual_tree_and_failure_writes_nothing(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    git("init", "-q", "-b", "main")
    git("config", "user.name", "test")
    git("config", "user.email", "test@example.com")
    Path("tools").mkdir()
    script = Path("tools/check-all.sh")
    script.write_text("#!/bin/sh\nexit 0\n")
    script.chmod(0o755)
    git("add", ".")
    git("commit", "-qm", "fixture")
    output = tmp_path / ".git/output"
    monkeypatch.setenv("GITHUB_ACTIONS", "true")
    monkeypatch.setenv("GITHUB_EVENT_NAME", "schedule")
    monkeypatch.setenv("GITHUB_OUTPUT", str(output))
    cmd = [sys.executable, str(ROOT / "tools/ci_scope.py")]
    subprocess.run(cmd, check=True)
    assert output.read_text().splitlines() == ["scope=full", "tree=" + git("rev-parse", "HEAD^{tree}")]
    output.unlink()
    script.write_text("#!/bin/sh\nexit 1\n")
    assert subprocess.run(cmd).returncode == 1
    assert not output.exists()


def test_readme_runs_website_install_contract():
    assert ci.classify({"README.md"}) == "website"


@pytest.mark.parametrize("scope,required", [
    ("docs", "test_settings_dashboard_is_documented"),
    ("docs", "test_preview_dashboard_is_documented_and_its_card_is_a_resource"),
    ("website", "test_indexnow.py"),
])
def test_content_scope_retains_consumers(scope, required, monkeypatch):
    calls = []
    monkeypatch.setattr(ci, "run", lambda *args, **kwargs: calls.append(" ".join(args)))
    ci.check(scope)
    assert any(required in call for call in calls)


def test_mixed_local_changes_run_website_for_untracked_and_staged_files(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    monkeypatch.delenv("GITHUB_ACTIONS", raising=False)
    git("init", "-q", "-b", "main")
    git("config", "user.name", "test")
    git("config", "user.email", "test@example.com")
    git("commit", "--allow-empty", "-qm", "base")
    git("update-ref", "refs/remotes/origin/main", "HEAD")
    Path("website").mkdir()
    Path("website/page.tsx").touch()
    Path("other.py").touch()
    calls = []
    monkeypatch.setattr(ci, "run", lambda *args, **kwargs: calls.append(" ".join(args)))
    for staged in (False, True):
        if staged:
            git("add", ".")
        paths = ci.changed_paths({})
        assert ci.classify(paths) == "full"
        ci.check("full", paths)
        assert "tools/check-all.sh" in calls
        assert "npm run build" in calls and "npm run e2e" in calls
        calls.clear()


def test_missing_local_base_runs_both_suites(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    monkeypatch.delenv("GITHUB_ACTIONS", raising=False)
    git("init", "-q", "-b", "main")
    Path("website").mkdir()
    Path("website/edit.ts").touch()
    calls = []
    monkeypatch.setattr(ci, "run", lambda *args, **kwargs: calls.append(" ".join(args)))
    paths = ci.changed_paths({})
    ci.check(ci.classify(paths), paths)
    assert "tools/check-all.sh" in calls and "npm run e2e" in calls
