"""The same conservative change selection protects local and hosted checks."""
import json
import os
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
    return ci.select_scope(env)[0]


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
    if job == "framework":
        assert data["jobs"][job]["if"] == "always()"
    else:
        assert "if" not in data["jobs"][job]
    concurrency = data["concurrency"]
    assert "github.event_name == 'pull_request'" in concurrency["cancel-in-progress"]
    assert all(key in concurrency["group"] for key in ("github.workflow", "pull_request.number", "github.run_id"))
    steps = data["jobs"]["catalog" if job == "framework" else job]["steps"]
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
        scope, paths = ci.select_scope({})
        assert scope == "full"
        ci.check("full", paths)
        # `other.py` has no known test: every fast check. Containers, the site's build and e2e are CI's.
        assert "tools/check-all.sh --local" in calls and "npm run typecheck" in calls
        assert "npm run build" not in calls and "npm run e2e" not in calls
        calls.clear()
        ci.check(*ci.select_scope({}, commit=True), commit=True)
        assert "tools/check-all.sh --local" in calls and "npm run typecheck" in calls
        assert "npm run build" not in calls and "npm run e2e" not in calls
        calls.clear()


def test_missing_local_base_runs_both_suites(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    monkeypatch.delenv("GITHUB_ACTIONS", raising=False)
    git("init", "-q", "-b", "main")
    Path("website").mkdir()
    Path("website/edit.ts").touch()
    calls = []
    monkeypatch.setattr(ci, "run", lambda *args, **kwargs: calls.append(" ".join(args)))
    ci.check(*ci.select_scope({}))
    assert "tools/check-all.sh" in calls and "npm run e2e" in calls


@pytest.fixture
def catalog(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    monkeypatch.delenv("GITHUB_ACTIONS", raising=False)
    git("init", "-q", "-b", "main")
    git("config", "user.name", "test")
    git("config", "user.email", "test@example.com")
    manifest = Path("components/ramka/component.yaml")
    manifest.parent.mkdir(parents=True)
    manifest.write_text("id: ramka\nversion: 1.2.3\ninputs: {}\n")
    git("add", ".")
    git("commit", "-qm", "base")
    git("update-ref", "refs/remotes/origin/main", "HEAD")
    return manifest


def test_commit_checks_only_the_new_edits_but_pr_keeps_shared_renderer(catalog):
    Path("tools").mkdir()
    Path("tools/domosenso_render.py").touch()
    git("add", ".")
    git("commit", "-qm", "shared renderer")
    page = catalog.parent / "cards/ng/pages/air.js"
    page.parent.mkdir(parents=True)
    page.touch()
    for staged in (False, True):
        if staged:
            git("add", ".")
        assert ci.select_scope({}, commit=True)[0] == "ramka-air"
        assert ci.select_scope({})[0] == "full"
    Path("another.py").touch()
    assert ci.select_scope({}, commit=True)[0] == "local"


def test_version_only_across_worktree_index_branch_and_actions(catalog):
    base = git("rev-parse", "HEAD")
    catalog.write_text(catalog.read_text().replace("1.2.3", "1.3.0"))
    (catalog.parent / "UPGRADE.md").touch()
    assert ci.select_scope({})[0] == "version"
    git("add", ".")
    assert ci.select_scope({})[0] == "version"
    git("commit", "-qm", "version")
    assert ci.select_scope({})[0] == "version"
    payload = Path(".git/event.json")
    payload.write_text(json.dumps({"pull_request": {"base": {"sha": base}}, "merge_group": {"base_sha": base}}))
    env = {"GITHUB_ACTIONS": "true", "GITHUB_EVENT_NAME": "pull_request", "GITHUB_EVENT_PATH": str(payload)}
    assert ci.select_scope(env)[0] == "version"
    assert ci.select_scope(dict(env, GITHUB_EVENT_NAME="merge_group"))[0] == "version"
    assert ci.select_scope(dict(env, GITHUB_EVENT_NAME="schedule"))[0] == "full"
    (catalog.parent / "templates").mkdir()
    (catalog.parent / "templates/package.yaml.j2").touch()
    assert ci.select_scope({})[0] == "ramka"
    catalog.write_text(catalog.read_text().replace("inputs:", "outputs:"))
    assert ci.select_scope({})[0] == "full"


@pytest.mark.parametrize("change", ["schema", "staged", "delete", "untracked", "duplicate", "mode", "symlink", "downgrade", "equal"])
def test_contract_changes_cannot_hide_behind_a_version(catalog, change):
    bump = catalog.read_text().replace("1.2.3", "1.3.0")
    catalog.write_text(bump)
    if change in ("schema", "staged"):
        catalog.write_text(bump + "provides: {}\n")
        if change == "staged":
            git("add", ".")
            catalog.write_text(bump)
    if change in ("downgrade", "equal"):
        catalog.write_text(bump.replace("1.3.0", "1.2.2" if change == "downgrade" else "1.2.03"))
    if change == "delete":
        catalog.unlink()
    if change == "untracked":
        git("rm", "-f", "--cached", str(catalog))
    if change == "duplicate":
        catalog.write_text(bump + "version: 1.3.1\n")
    if change == "mode":
        git("update-index", "--chmod=+x", str(catalog))
    if change == "symlink":
        catalog.unlink()
        catalog.symlink_to("elsewhere")
    assert ci.select_scope({})[0] == "full"


def test_commit_is_local_only_and_cannot_create_release_proof(tmp_path):
    output = tmp_path / "out"
    result = subprocess.run([sys.executable, "tools/ci_scope.py", "--commit", "--plan"],
                            env=dict(os.environ, GITHUB_ACTIONS="true", GITHUB_OUTPUT=str(output)))
    assert result.returncode != 0
    assert not output.exists()


def test_air_only_requires_a_known_view_file():
    page = "components/ramka/cards/ng/pages/air.js"
    assert ci.classify({page, "components/ramka/cards/ng/widgets/co2-bars.test.mjs"}) == "ramka-air"
    assert ci.classify({page, "components/ramka/cards/ng/widgets/history.js"}) == "ramka-ng"
    assert ci.classify({page, "components/ramka/templates/_home.jinja"}) == "ramka"
    assert ci.classify({page, "tools/domosenso_render.py"}) == "full"
    assert ci.classify({page, "components/lights/templates/room.jinja"}) == "full"


@pytest.fixture
def in_repository(monkeypatch):
    monkeypatch.chdir(ROOT)
    monkeypatch.delenv("GITHUB_ACTIONS", raising=False)
    calls = []
    monkeypatch.setattr(ci, "run", lambda *a, **kw: calls.append(" ".join(a)))
    return calls


@pytest.mark.parametrize("scope", ["version", "ramka-air"])
def test_short_ci_scopes_are_partial(scope, in_repository, monkeypatch, capsys):
    monkeypatch.setenv("GITHUB_ACTIONS", "true")
    ci.check(scope, {"components/ramka/cards/ng/pages/air.js"}, part="catalog")
    assert in_repository == ["tools/check-all.sh --local"]
    assert "partial" in capsys.readouterr().out


@pytest.mark.parametrize("commit", [True, False])
def test_local_runs_the_affected_tests_and_leaves_the_rest_to_ci(commit, in_repository, capsys):
    ci.check("full", {"components/energy/cards/energy-now-card.js"}, commit=commit)
    pytests = next(c for c in in_repository if " pytest " in c)
    assert "tests/test_energy_render.py" in pytests and "tests/test_catalog_content.py" in pytests
    assert "tests/test_release.py" not in pytests
    assert ("tests/test_ramka_ng.py" in pytests) == (not commit)      # it draws the card: a consumer
    assert any("node --test" in c and "components/energy/cards/" in c for c in in_repository)
    assert not any("check-all.sh" in c or "browser_check.mjs" in c for c in in_repository)
    assert "partial checks passed" in capsys.readouterr().out


def test_an_explicit_or_uncertain_full_run_keeps_everything(in_repository):
    ci.check("full", None)
    assert "tools/check-all.sh" in in_repository and "npm run e2e" in in_repository


def full_run_of(monkeypatch, proven, runs=None):
    import release
    asked = []
    monkeypatch.setattr(release, "github_json", lambda _root, path, **kw: [{"check_runs": [
        {"id": i, "name": name, "status": "completed" if result else "in_progress", "conclusion": result, "app": {"id": 15368}}
        for i, (name, result) in enumerate((runs or {}).get(path.split("/commits/")[1].split("/")[0], []))]}])

    def verify(_root, sha, _required):
        asked.append(sha)
        if sha not in proven:
            raise release.ReleaseError("no proof")
    monkeypatch.setattr(release, "verify_ci", verify)
    return asked


def test_browser_result_is_reused_only_from_a_proven_commit_with_the_same_pages(catalog, monkeypatch):
    runner = Path("tools/ramka_ng_browser_check.mjs")
    runner.parent.mkdir()
    runner.write_text((ROOT / runner).read_text())
    git("add", ".")
    git("commit", "-qm", "runner")
    older = git("rev-parse", "HEAD")
    Path("notes.md").touch()
    git("add", ".")
    git("commit", "-qm", "short run")
    base = git("rev-parse", "HEAD")
    Path("tools/other.py").touch()
    git("add", ".")
    git("commit", "-qm", "work")
    payload = Path(".git/event.json")
    payload.write_text(json.dumps({"pull_request": {"base": {"sha": base}}}))
    env = {"GITHUB_ACTIONS": "true", "GITHUB_EVENT_NAME": "pull_request", "GITHUB_EVENT_PATH": str(payload),
           "GITHUB_REPOSITORY": "owner/catalog"}
    asked = full_run_of(monkeypatch, {older})
    assert ci.proven_browser(env) == older and asked == [base, older]
    for event in ("schedule", "workflow_dispatch"):
        assert ci.proven_browser(dict(env, GITHUB_EVENT_NAME=event)) is None
    assert ci.proven_browser({}) is None
    full_run_of(monkeypatch, set())
    assert ci.proven_browser(env) is None
    # A red or unfinished run on any of the commits is a doubt, whichever of them has the proof, and also when a
    # later run is green: that one may have reused a result.
    red, green, running = "failure", "success", None
    for sha in (base, older):
        for proven in ({older}, {older, base}):
            for runs in ([("browser", red)], [("browser", red), ("browser", green), ("framework", green)], [("browser", "cancelled")],
                         [("browser", green), ("browser", running)], [("framework", green), ("framework", red)], [("framework", running)]):
                full_run_of(monkeypatch, proven, {sha: runs})
                assert ci.proven_browser(env) is None, (sha == base, runs)
    full_run_of(monkeypatch, {older, base}, {base: [("framework", red), ("framework", green), ("browser", green)]})
    assert ci.proven_browser(env) == base
    for name in ("components/energy/cards/energy-now-card.js", "tools/ci_scope.py", "tools/ramka_ng_browser_check.mjs"):
        path = Path(name)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("changed")
        git("add", ".")
        git("commit", "-qm", "a page or the check")
        assert ci.proven_browser(env) is None, name
        git("reset", "-q", "--hard", "HEAD~1")


@pytest.mark.parametrize("path,expected", [
    ("components/ramka/cards/ng/ramka-app.js", True), ("components/floorplan/cards/floorplan-card.js", True),
    ("components/ramka/translations/pl.json", True), ("components/energy/translations/en.json", True), ("examples/demo-home/floorplan.json", True),
    ("tools/ramka_ng_phone_check.mjs", True), (".github/workflows/check.yml", True),
    ("components/energy/templates/package.yaml.j2", False), ("tests/test_ramka_ng.py", False), ("tools/release_status.py", False),
])
def test_browser_inputs(path, expected, monkeypatch):
    monkeypatch.chdir(ROOT)
    assert ci.browser_input(path) is expected


def test_browser_inputs_are_unknown_without_the_runner(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    assert ci.browser_input("docs/any.md")


def test_air_with_release_notes_and_plain_bump_keeps_air_coverage(catalog):
    page = catalog.parent / "cards/ng/pages/air.js"
    page.parent.mkdir(parents=True)
    page.touch()
    (catalog.parent / "README.md").touch()
    assert ci.select_scope({})[0] == "ramka-air"
    catalog.write_text(catalog.read_text().replace("1.2.3", "1.3.0"))
    assert ci.select_scope({})[0] == "ramka-air"
    catalog.write_text(catalog.read_text() + "provides: {}\n")
    assert ci.select_scope({})[0] == "full"


def test_air_cases_cover_overviews_and_dashboard():
    assert {"header-dash-home", "header-ambient-air", "header-dash-air", "header-ambient-overview",
            "air-overview", "ambient-short"} <= set(ci.AIR_CASES.split(","))


def test_both_agents_share_commit_and_pr_commands():
    assert (ROOT / "CLAUDE.md").read_text().strip() == "@AGENTS.md"
    for path in ("AGENTS.md", ".ai/skills/check/SKILL.md", "docs/CHECKS.md"):
        text = (ROOT / path).read_text()
        assert "python3 tools/ci_scope.py --commit" in text
        assert "python3 tools/ci_scope.py --plan" in text


@pytest.mark.parametrize("scope", ["full", "ramka", "ramka-air", "lights", "version", "docs"])
def test_ci_runs_chrome_only_in_its_own_part(scope, monkeypatch):
    calls = []
    monkeypatch.setattr(ci, "run", lambda *args, **kwargs: calls.append(args))
    monkeypatch.setenv("GITHUB_ACTIONS", "true")
    ci.check(scope, part="catalog")
    assert not any("node" in cmd for cmd in calls)
    if scope in ("full", "ramka"):
        assert ("tools/check-all.sh", "--ci-catalog") in calls
    calls.clear()
    ci.check(scope, part="browser")
    if scope in ("full", "ramka", "ramka-air"):
        assert "tools/ramka_ng_browser_check.mjs" in calls[0]
        # The phone sizes go with everything but an edit of the Air view alone.
        assert [c[1] for c in calls[1:]] == ([] if scope == "ramka-air" else ["tools/ramka_ng_phone_check.mjs"])
        assert ("--only" in calls[0]) == (scope == "ramka-air")
    else:
        assert not calls


@pytest.mark.parametrize("scope", ["full", "lights", "plants", "ramka", "ramka-ng", "ramka-ng-ha", "ramka-ng-runner",
                                   "ramka-air", "version", "docs", "agents", "website"])
def test_ci_runs_containers_for_every_scope_with_a_runtime(scope, monkeypatch, capsys):
    calls = []
    monkeypatch.setattr(ci, "run", lambda *args, **kwargs: calls.append((args, kwargs["env"]["CHECK_COMPONENT"])))
    monkeypatch.setenv("GITHUB_ACTIONS", "true")
    ci.check(scope, part="containers")
    if scope in ("ramka-air", "version", "docs", "agents", "website"):
        assert not calls and f"No container checks for {scope}" in capsys.readouterr().out
    else:
        assert calls == [(("tools/check-all.sh", "--ci-containers"), "" if scope == "full" else scope)]


def test_ng_release_with_documentation_fixtures_and_runner(catalog):
    old = '    - {id: "input_text.<prefix>_ng_<s>_rotation", stability: stable, note: "initial"}\n'
    extra = '    - {id: "input_select.<prefix>_ng_<s>_photos", stability: stable, options: [one, two], note: "new"}\n'
    catalog.write_text(catalog.read_text() + "provides:\n  entities:\n" + old)
    language = catalog.parent / "translations/en.json"
    language.parent.mkdir()
    language.write_text('{"ng":{}}')
    git("add", ".")
    git("commit", "-qam", "existing contract")
    git("update-ref", "refs/remotes/origin/main", "HEAD")
    for name in ("components/ramka/cards/ng/ramka-app.js", "components/ramka/templates/package.yaml.j2",
                 "components/ramka/templates/_ng-app.jinja", "components/ramka/translations/en.json",
                 ".ai/specs/SPEC-123-ramka-fixture.md", "docs/superpowers/plans/ramka.md", "docs/HOME_STAGING.md",
                 "tests/test_ramka_ng.py", "tests/fixtures/ramka_golden/ramka-settings.pl.yaml",
                 "tools/ramka_ng_browser_check.mjs", "tools/ramka_ng_browser_check.test.mjs"):
        path = Path(name)
        path.parent.mkdir(exist_ok=True, parents=True)
        path.touch()
    language.write_text('{"ng":{"new":"text"}}')
    updated = catalog.read_text().replace("1.2.3", "1.3.0").replace(old, extra + old.replace("initial", "updated"))
    catalog.write_text(updated)
    assert ci.select_scope({}, commit=True)[0] == "ramka-ng-runner"
    git("add", ".")
    assert ci.select_scope({})[0] == "ramka-ng-runner"
    for bad in (updated.replace("inputs: {}", "inputs: {new: true}"), updated.replace("stable", "deprecated"),
                updated.replace("1.3.0", "1.2.2"), updated.replace("_rotation", "_removed"),
                updated.replace("_ng_", "_global_"), updated + "artifacts: {}\n"):
        catalog.write_text(bad)
        assert ci.select_scope({})[0] == "full"
    git("add", ".")
    catalog.write_text(updated)
    assert ci.select_scope({})[0] == "full"


def test_ng_selection_respects_boundaries():
    page = "components/ramka/cards/ng/pages/ambient.js"
    assert ci.classify({page}) == "ramka-ng"
    assert ci.classify({page, "components/ramka/cards/weather.js"}) == "ramka"
    for other in ["tools/ci_scope.py", "components/plants/README.md", "tools/other.mjs",
                  "schemas/component.yaml", "components/ramka/notices.yaml", "docs/runner.py"]:
        assert ci.classify({page, other}) == "full"
    assert ci.classify({"tools/ramka_ng_browser_check.mjs"}) == "full"


def test_ng_pr_and_local_browser_keep_all_ng_groups(monkeypatch):
    calls = []
    monkeypatch.setattr(ci, "run", lambda *a, **kw: calls.append((a, kw)))
    ci.check("ramka-ng", part="browser")
    assert "tools/ramka_ng_phone_check.mjs" in calls.pop()[0]
    args, _ = calls.pop()
    assert set(args[args.index("--only")+1].split(",")) == {
        "ambient", "header", "centre", "settings", "air", "warnings"}
    ci.check("ramka-ng", part="catalog")
    args, kwargs = calls.pop()
    assert args == ("tools/check-all.sh", "--ci-catalog")
    assert kwargs["env"]["CHECK_COMPONENT"] == "ramka-ng"


def test_local_branch_preflight_uses_release_holds(monkeypatch):
    calls = []
    monkeypatch.setattr(ci, "run", lambda *a, **kw: calls.append(a))
    monkeypatch.delenv("GITHUB_ACTIONS", raising=False)
    paths = {"components/ramka/templates/package.yaml.j2"}
    ci.check("ramka", paths)
    assert calls[0] == ("uv", "run", "tools/release_preflight.py", "--changed-since", "origin/main",
                        "--hold", "remote-access")
    calls.clear()
    ci.check("ramka", paths, commit=True)
    assert all("tools/release_preflight.py" not in args for args in calls)


def test_reuse_full_only_for_verified_main_push(monkeypatch):
    import release
    calls = []
    monkeypatch.setattr(release, "verify_ci", lambda *args: calls.append(args))
    sha = "1" * 40
    monkeypatch.setattr(ci, "git", lambda *args: sha)
    push = dict(GITHUB_ACTIONS="true", GITHUB_REF="refs/heads/main", GITHUB_SHA=sha, GITHUB_EVENT_NAME="push")
    for event in ("pull_request", "merge_group", "schedule", "workflow_dispatch"):
        assert not ci.verified_push(dict(push, GITHUB_EVENT_NAME=event))
    assert not ci.verified_push(dict(push, GITHUB_SHA="2" * 40))
    assert not ci.verified_push(dict(push, GITHUB_REF="refs/heads/other"))
    assert not calls
    assert ci.verified_push(push)
    assert calls == [(Path.cwd(), sha, release.parse_required_checks(["framework=15368", "website=15368"]))]

    def unavailable(*args):
        raise release.ReleaseError("no proof")

    monkeypatch.setattr(release, "verify_ci", unavailable)
    assert not ci.verified_push(push)


def test_reuse_never_mints_release_evidence(monkeypatch):
    monkeypatch.setattr(ci, "run", lambda *args, **kwargs: pytest.fail("unexpected suite"))
    for part in ("catalog", "containers", "browser"):
        ci.check("verified-push", part=part)
    jobs = yaml.safe_load((ROOT / ".github/workflows/check.yml").read_text())["jobs"]
    assert jobs["catalog-proof"]["if"] == "needs.framework.outputs.scope == 'full'"


def test_ng_package_promotes_view_to_ha_coverage(monkeypatch):
    paths = {"components/ramka/cards/ng/pages/ambient.js", "components/ramka/templates/package.yaml.j2"}
    assert ci.classify(paths) == "ramka-ng-ha"
    calls = []
    monkeypatch.setattr(ci, "run", lambda *a, **kw: calls.append(a))
    ci.check("ramka-ng-ha", part="browser")
    assert ci.NG_CASES in calls[0]


def test_shared_ramka_card_keeps_classic_coverage_with_settings_goldens():
    paths = {"components/ramka/cards/ng/pages/settings.js", "components/ramka/cards/timer-browser.js",
             "tests/fixtures/ramka_golden/ramka-settings.en.yaml", ".ai/specs/SPEC-123-ramka.md"}
    assert ci.classify(paths) == "ramka"
    assert ci.classify(paths | {"components/ramka/component.yaml"}) == "full"
    assert ci.classify(paths | {"tools/other.py"}) == "full"


def test_shared_browser_runner_with_ng_needs_every_case(monkeypatch):
    paths = {"components/ramka/cards/ng/pages/ambient.js", "tools/ramka_ng_browser_check.mjs"}
    scope = ci.classify(paths)
    assert scope == "ramka-ng-runner"
    calls = []
    monkeypatch.setattr(ci, "run", lambda *a, **kw: calls.append(a))
    ci.check(scope, paths, part="browser")
    assert [c[1] for c in calls] == ["tools/ramka_ng_browser_check.mjs", "tools/ramka_ng_phone_check.mjs"]
    assert "--only" not in calls[0]


def test_ng_with_shared_translation_keeps_classic(catalog):
    path = catalog.parent / "translations/en.json"
    path.parent.mkdir()
    path.write_text('{"ng":{"test":"a"},"ui":{"timers":"a"}}')
    git("add", ".")
    git("commit", "-qm", "translation baseline")
    git("update-ref", "refs/remotes/origin/main", "HEAD")
    page = catalog.parent / "cards/ng/pages/ambient.js"
    page.parent.mkdir(parents=True)
    page.touch()
    path.write_text('{"ng":{"test":"b"},"ui":{"timers":"a"}}')
    assert ci.select_scope({})[0] == "ramka-ng"
    path.write_text('{"ng":{"test":"b"},"ui":{"timers":"c"}}')
    assert ci.select_scope({})[0] == "ramka"
    git("add", ".")
    path.write_text('{"ng":{"test":"b"},"ui":{"timers":"a"}}')
    assert ci.select_scope({})[0] == "ramka"


def test_explicit_full_includes_release_preflight(monkeypatch):
    monkeypatch.delenv("GITHUB_ACTIONS", raising=False)
    calls = []
    monkeypatch.setattr(ci, "run", lambda *a, **kw: calls.append(a))
    ci.check("full", None)
    assert calls[0] == ("uv", "run", "tools/release_preflight.py", "--hold", "remote-access")


def test_a_change_that_selects_most_of_the_suite_waits_its_turn(monkeypatch):
    import affected_tests
    calls = []
    monkeypatch.setattr(ci, "run", lambda *args, **kwargs: calls.append(args))
    for count, waits in ((3, False), (60, True)):
        calls.clear()
        monkeypatch.setattr(affected_tests, "affected", lambda *_a, **_kw: ([f"tests/test_{i}.py" for i in range(count)], []))
        ci.check_affected("full", ["tools/any.py"], commit=True)
        assert any("tools/queue_run.py" in call and "pytest" in call for call in calls) is waits
