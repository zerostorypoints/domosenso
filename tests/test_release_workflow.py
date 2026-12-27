"""The Release workflow (SPEC-027) and the hold list it shares with the Release reminder."""
import re
import subprocess
from pathlib import Path

import yaml

REPO = Path(__file__).resolve().parents[1]
WORKFLOWS = REPO / ".github" / "workflows"


def workflow(name: str) -> dict:
    data = yaml.safe_load((WORKFLOWS / name).read_text(encoding="utf-8"))
    data["on"] = data.pop(True, data.get("on"))   # YAML 1.1 reads `on:` as true
    return data


def scripts(data: dict) -> list[str]:
    return [step["run"] for job in data["jobs"].values() for step in job["steps"] if "run" in step]


def test_release_runs_after_the_website_check_on_main_one_at_a_time():
    data = workflow("release.yml")
    assert data["on"]["workflow_run"] == {"workflows": ["Framework website"], "types": ["completed"]}
    assert "workflow_dispatch" in data["on"]
    assert data["concurrency"] == {"group": "release", "cancel-in-progress": False}
    condition = data["jobs"]["release"]["if"]
    for part in ("conclusion == 'success'", "event == 'push'", "head_branch == 'main'"):
        assert part in condition
    # The workflow's names match the workflows they wait for.
    assert workflow("website.yml")["name"] == "Framework website"


def test_required_checks_answer_the_merge_queue():
    # `framework` and `website` are main's required checks: the merge queue waits for both on its
    # own event, and a workflow that does not run there leaves every queued pull request waiting.
    for name, job in (("check.yml", "framework"), ("website.yml", "website")):
        data = workflow(name)
        assert {"pull_request", "merge_group", "push"} <= set(data["on"])
        assert job in data["jobs"]
        assert data["jobs"][job].get("if", "always()") == "always()"
    # The preflight compares a pull request with its base branch; a merge group has none to name.
    preflight = next(step for step in workflow("check.yml")["jobs"]["catalog"]["steps"]
                     if step.get("name") == "Release preflight")
    assert preflight["if"] == "github.event_name == 'pull_request'"


def test_release_has_only_the_permissions_it_uses():
    assert workflow("release.yml")["permissions"] == {
        "contents": "write", "pull-requests": "write", "actions": "write", "checks": "read"}


def test_release_tags_on_the_commits_ci_result_and_never_forces():
    data = workflow("release.yml")
    text = "\n".join(scripts(data))
    # The commit's own checks are the gate; the 20-minute local gate runs only without them.
    fast = text.index('uv run tools/release.py "$id" --skip-checks $required')
    full = text.index('uv run tools/release.py "$id"; then echo "::error::release.py refused $tag"')
    assert fast < full
    # The checks it names are main's required ones: the jobs the merge queue waits for, by GitHub Actions.
    required = dict(item.split("=") for item in data["jobs"]["release"]["env"]["REQUIRED_CHECKS"].split())
    assert required == {"framework": "15368", "website": "15368"}
    assert "framework" in workflow("check.yml")["jobs"] and "website" in workflow("website.yml")["jobs"]
    assert 'git push origin "refs/tags/$tag"' in text
    assert 'uv run tools/publish_release.py "$id" --no-export' in text
    assert "gh workflow run release-reminder.yml" in text
    pushes = re.findall(r"git push[^\n;]*", text)
    assert len(pushes) == 2   # the tag, the website branch
    for push in pushes:
        for forbidden in (r"\s(--force|-f|--force-with-lease|--delete|-d|--mirror|--tags)\b", r"\bmain\b", r"\+"):
            assert not re.search(forbidden, push), (push, forbidden)


def test_one_website_pull_request_per_run():
    """Amendment 2: the tags of one run share a branch, one export and one pull request."""
    text = "\n".join(scripts(workflow("release.yml")))
    tag_loop, website = text.split('done < "$RUNNER_TEMP/untagged.txt"', 1)
    assert "publish_release.py" not in tag_loop and "gh pr create" not in tag_loop
    assert text.count("gh pr create") == 1 and text.count("git switch -q -c") == 1
    assert text.count("uv run tools/export_website.py --verify-remote") == 1
    assert 'branch="release/website-$id-$version"' in website   # one tag: the name it always had
    assert 'title="website: publish $id $version"' in website
    assert 'branch="release/website-$(git rev-parse --short "$SHA")"' in website


def test_scratch_files_stay_out_of_the_checkout():
    """release.py refuses a checkout with untracked files."""
    text = "\n".join(scripts(workflow("release.yml")))
    for name in ("status.txt", "untagged.txt", "pushed.txt", "published.txt", "notes.md", "body.md"):
        assert re.findall(rf'\S*{re.escape(name)}', text) and all(
            "$RUNNER_TEMP" in m for m in re.findall(rf'"?\S*{re.escape(name)}"?', text)), name


def test_every_step_is_valid_bash():
    for name in ("release.yml", "release-reminder.yml"):
        for script in scripts(workflow(name)):
            result = subprocess.run(["bash", "-n"], input=script, capture_output=True, text=True)
            assert result.returncode == 0, (name, result.stderr)


def test_both_workflows_read_the_one_hold_list():
    ids = [line for line in (REPO / ".github" / "release-hold").read_text().splitlines() if line and not line.startswith("#")]
    # The list is data (a component held while it is developed); each entry must be a component.
    assert "remote-access" in ids
    assert all((REPO / "components" / i / "component.yaml").is_file() for i in ids), ids
    for name in ("release.yml", "release-reminder.yml"):
        text = "\n".join(scripts(workflow(name)))
        assert "grep -v '^#' .github/release-hold" in text, name
        assert "HOLD" not in text, name


def test_release_proof_is_separate_from_protected_checks():
    jobs = workflow("check.yml")["jobs"]
    for part in ("catalog", "containers", "browser"):
        job = jobs[part]
        assert "needs" not in job and "if" not in job
        assert job["outputs"]["scope"] == "${{ steps.verify.outputs.scope }}"
        assert job["outputs"]["tree"] == "${{ steps.verify.outputs.tree }}"
        verify = next(step for step in job["steps"] if step.get("id") == "verify")
        assert verify["run"] == f"python3 tools/ci_scope.py --ci-part {part}"
        assert "continue-on-error" not in verify
    gate = jobs["framework"]
    assert set(gate["needs"]) == {"catalog", "containers", "browser"} and gate["if"] == "always()"
    assert gate["outputs"] == {key: "${{ needs.catalog.outputs." + key + " }}" for key in ("scope", "tree")}
    step, = gate["steps"]
    for part in ("catalog", "containers", "browser"):
        for field in ("result", "outputs.scope", "outputs.tree"):
            assert "${{ needs." + part + "." + field + " }}" in step["env"].values()
    valid = {name: ("success" if ".result" in expr else "full" if ".scope" in expr else "a" * 40)
             for name, expr in step["env"].items()}
    def passes(values):
        return subprocess.run(["bash", "-e", "-c", step["run"]], env=values).returncode == 0
    assert passes(valid)
    for name in valid:
        assert not passes({**valid, name: ""})
        assert not passes({**valid, name: "failure"})
