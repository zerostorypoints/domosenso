#!/usr/bin/env python3
"""Verify a generated website release before giving the merge job a PR number and SHAs.

Run on a clean checkout of main with a read-only GitHub token. The candidate is read as Git
objects. Its working tree, workflows, artifacts and dependencies are never used here.
"""
from __future__ import annotations

import json
import os
from pathlib import Path
import re
import subprocess
import sys
from tempfile import TemporaryDirectory

from publish_release import PublishError, publish

PUBLICATION = "website/content/publication.json"
CHECKS = {"check.yml": "framework", "website.yml": "website"}
BRANCH = re.compile(r"release/website-[a-z0-9][a-z0-9.-]*")
SHA = re.compile(r"[0-9a-f]{40}")
VERSION = re.compile(r"[0-9]+\.[0-9]+\.[0-9]+")


def command(root, *args):
    return subprocess.run(args, cwd=root, check=True, text=True, stdout=subprocess.PIPE).stdout.strip()


def eligible_pull(pr, repository, bot, branch, head):
    source, target = pr["head"], pr["base"]
    return (
        pr["state"] == "open" and not pr["draft"]
        and pr["user"]["type"] == "Bot" and pr["user"]["login"] == f"{bot}[bot]"
        and pr["title"].startswith("website: publish ")
        and any(label["name"] == "website-publish" for label in pr["labels"])
        and source["ref"] == branch and source["sha"] == head and BRANCH.fullmatch(branch) is not None
        and (source.get("repo") or {}).get("full_name") == repository
        and target["ref"] == "main" and (target.get("repo") or {}).get("full_name") == repository
    )


def green_checks(runs, repository, branch, head):
    for workflow, check in CHECKS.items():
        run = runs.get(workflow) or {}
        if not (
            (run.get("path") or "").partition("@")[0] == f".github/workflows/{workflow}"
            and run.get("event") == "pull_request"
            and (run.get("head_repository") or {}).get("full_name") == repository
            and run.get("head_branch") == branch and run.get("head_sha") == head
            and run.get("status") == "completed" and run.get("conclusion") == "success"
        ):
            return False
        jobs = [job for job in run.get("jobs", []) if job["name"] == check]
        if len(jobs) != 1 or jobs[0]["status"] != "completed" or jobs[0]["conclusion"] != "success":
            return False
    return True


def components(publication):
    entries = json.loads(publication)["components"]
    result = {entry["id"]: entry["version"] for entry in entries}
    if len(result) != len(entries) or not all(isinstance(v, str) and VERSION.fullmatch(v) for v in result.values()):
        raise ValueError("invalid publication entries")
    return result


def export_website(root):
    command(root, sys.executable, str(root / "tools/export_website.py"), "--verify-remote")


def publication_origin(root, base, head):
    """Return the original publication and its base if only clean main updates follow it."""
    commits = command(root, "git", "log", "--first-parent", "--reverse",
                      "--format=%H %T %P", f"{base}..{head}").splitlines()
    if not commits:
        return None
    generated, *updates = (line.split() for line in commits)
    if len(generated) != 3:
        return None
    initial, _, initial_base = generated
    if not updates:
        return (initial, initial_base) if initial == head and initial_base == base else None

    main_history = command(root, "git", "rev-list", "--first-parent", base).splitlines()
    main_order = {sha: position for position, sha in enumerate(reversed(main_history))}
    if initial_base not in main_order:
        return None
    previous, previous_base = initial, initial_base
    for update in updates:
        if len(update) != 4:
            return None
        commit, tree, first_parent, merged_base = update
        if (first_parent != previous or merged_base not in main_order
                or main_order[merged_base] <= main_order[previous_base]):
            return None
        # A clean merge must reproduce the saved tree, including any intermediate update.
        try:
            merged_tree = command(root, "git", "merge-tree", "--write-tree", previous, merged_base)
        except subprocess.CalledProcessError:
            return None
        if merged_tree != tree:
            return None
        previous, previous_base = commit, merged_base
    return (initial, initial_base) if previous == head and previous_base == base else None


def matches_generated_tree(root, head, export):
    current = components((root / PUBLICATION).read_text(encoding="utf-8"))
    proposed = components(command(root, "git", "show", f"{head}:{PUBLICATION}"))
    if current.keys() != proposed.keys():
        return False
    changed = sorted(cid for cid in current if current[cid] != proposed[cid])
    if not changed or any(
        tuple(map(int, proposed[cid].split("."))) <= tuple(map(int, current[cid].split("."))) for cid in changed
    ):
        return False
    for cid in changed:
        publish(root, cid)
    export(root)
    command(root, "git", "add", "-A", "--", "website")
    try:
        return command(root, "git", "write-tree") == command(root, "git", "rev-parse", f"{head}^{{tree}}")
    finally:
        # A main push can inspect several open publications in the same checkout.
        command(root, "git", "restore", "--source=HEAD", "--staged", "--worktree", "--", "website")


def verify_tree(root, base, head, *, export=export_website):
    if command(root, "git", "rev-parse", "HEAD") != base or command(root, "git", "status", "--porcelain"):
        raise ValueError("the verifier needs a clean checkout of the expected main commit")
    origin = publication_origin(root, base, head)
    if origin is None:
        return False
    initial, initial_base = origin
    if initial != head:
        # Verify the original tree before any later main change can hide an extra edit.
        with TemporaryDirectory(prefix="website-publication-") as directory:
            initial_root = Path(directory) / "main"
            command(root, "git", "worktree", "add", "--quiet", "--detach", str(initial_root), initial_base)
            try:
                if not matches_generated_tree(initial_root, initial, export):
                    return False
            finally:
                command(root, "git", "worktree", "remove", "--force", str(initial_root))
    return matches_generated_tree(root, head, export)


def publication_action(root, base, head, *, export=export_website):
    """Check the candidate tree and, for a stale head, verify a prospective clean update."""
    if command(root, "git", "merge-base", "--all", head, base) == base:
        return "merge" if verify_tree(root, base, head, export=export) else None
    try:
        tree = command(root, "git", "merge-tree", "--write-tree", head, base)
    except subprocess.CalledProcessError:
        return None
    # This temporary Git object lets the normal verifier inspect both the original
    # publication and the exact result of merging current main into the PR branch.
    updated = command(root, "git", "-c", "user.name=Website publication verifier",
                      "-c", "user.email=website-verifier@example.invalid",
                      "commit-tree", tree, "-p", head, "-p", base, "-m", "Verify main update")
    return "update" if verify_tree(root, base, updated, export=export) else None


def evaluate(root, repository, bot, event):
    def api(path, **query):
        args = [item for key, value in query.items() for item in ("-f", f"{key}={value}")]
        return json.loads(command(root, "gh", "api", "-X", "GET", f"repos/{repository}/{path}", *args))

    trigger = event.get("workflow_run")
    if trigger is None:
        if (event.get("ref") != "refs/heads/main"
                or (event.get("repository") or {}).get("full_name") != repository):
            return None
        # A main push can make a publication stale after its checks already finished.
        for pr in api("pulls", state="open", base="main", per_page=100):
            branch, head = pr["head"]["ref"], pr["head"]["sha"]
            if BRANCH.fullmatch(branch) and SHA.fullmatch(head) and eligible_pull(pr, repository, bot, branch, head):
                result = evaluate_head(root, repository, bot, branch, head, api)
                if result is not None:
                    return result
        return None

    branch, head = trigger.get("head_branch"), trigger.get("head_sha")
    if not (
        trigger.get("event") == "pull_request" and trigger.get("conclusion") == "success"
        and (trigger.get("head_repository") or {}).get("full_name") == repository
        and isinstance(branch, str) and BRANCH.fullmatch(branch)
        and isinstance(head, str) and SHA.fullmatch(head)
    ):
        return None
    return evaluate_head(root, repository, bot, branch, head, api)


def evaluate_head(root, repository, bot, branch, head, api):
    owner = repository.partition("/")[0]
    # Some Actions runs have no pull_requests metadata. The branch must have
    # belonged to exactly one PR, including closed PRs with runs still visible.
    pulls = api("pulls", state="all", head=f"{owner}:{branch}", per_page=100)
    if len(pulls) != 1 or not eligible_pull(pulls[0], repository, bot, branch, head):
        return None
    pr = pulls[0]
    number, base = pr["number"], pr["base"]["sha"]
    if type(number) is not int or number < 1 or not SHA.fullmatch(base):
        raise ValueError("invalid PR number or base SHA")
    if base != command(root, "git", "rev-parse", "HEAD"):
        return None
    timeline = api(f"issues/{number}/timeline", per_page=100)
    if len(timeline) >= 100 or any(
        item["event"] in {"base_ref_changed", "automatic_base_change_succeeded"} for item in timeline
    ):
        return None
    runs = {}
    for workflow in CHECKS:
        latest = api(f"actions/workflows/{workflow}/runs", event="pull_request",
                     head_sha=head, per_page=1)["workflow_runs"]
        if not latest or latest[0]["conclusion"] != "success":
            return None
        run = latest[0]
        if any(link["number"] != number for link in run.get("pull_requests", [])):
            return None
        run_id, attempt = int(run["id"]), int(run["run_attempt"])
        run["jobs"] = api(f"actions/runs/{run_id}/attempts/{attempt}/jobs", per_page=100)["jobs"]
        runs[workflow] = run
    if not green_checks(runs, repository, branch, head):
        return None
    command(root, "git", "fetch", "--no-tags", "origin", f"refs/pull/{number}/head")
    if command(root, "git", "rev-parse", "FETCH_HEAD") != head:
        return None
    action = publication_action(root, base, head)
    return {"number": number, "head": head, "base": base, "action": action} if action else None


def main():
    root = Path(__file__).resolve().parent.parent
    try:
        event = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text(encoding="utf-8"))
        result = evaluate(root, os.environ["GITHUB_REPOSITORY"], os.environ["PUBLISH_APP_SLUG"], event)
    except (KeyError, TypeError, ValueError, OSError, PublishError, subprocess.CalledProcessError):
        print("Website publication verification failed. No merge authorized.", file=sys.stderr)
        return 1
    if result is None:
        print("No eligible website publication with both checks and an exact generated tree.")
        return 0
    with Path(os.environ["GITHUB_OUTPUT"]).open("a", encoding="utf-8") as out:
        out.writelines(f"{name}={value}\n" for name, value in result.items())
    print(f"Verified generated website publication PR #{result['number']} at {result['head']}: {result['action']}.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
