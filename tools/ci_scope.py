"""Internal check selection shared by Actions and local contributors. Run from the catalog root."""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import sys

COMPONENTS = ("lights", "plants", "ramka")


def website_input(path):
    # website/src/lib/install.test.ts checks the commands in the root README.
    return path.startswith("website/") or path == "README.md"


def classify(paths: set[str] | None) -> str:
    # Only shorten checks for a homogeneous, known set of paths. A move includes both sides.
    if not paths or any("\n" in p or "\r" in p for p in paths):
        return "full"
    if all(website_input(p) for p in paths):
        return "website"
    if all((p.startswith("docs/") and p.endswith(".md")) or
           (p.startswith("docs/design/") and p.endswith((".html", ".png", ".jpg", ".jpeg", ".webp"))) or
           re.fullmatch(r"components/[\w-]+/(README|UPGRADE)\.md", p) or
           p == "CONTRIBUTING.md" for p in paths):
        return "docs"
    if all(p in {"AGENTS.md", "CLAUDE.md", "tests/test_agents_check.py"} or
           re.fullmatch(r"\.ai/skills/[\w-]+/SKILL\.md|\.(agents|claude)/skills/[\w-]+", p)
           for p in paths):
        return "agents"
    for name in COMPONENTS:
        root = f"components/{name}/"
        sources = tuple(root + folder for folder in ("templates/", "cards/", "themes/", "translations/"))
        related = {root + "README.md", root + "UPGRADE.md", f"tests/test_{name}_render.py"}
        if any(p.startswith(sources) for p in paths) and all(
            p.startswith(sources) or p in related for p in paths
        ):
            return name
    return "full"


def git(*args):
    return subprocess.check_output(["git", *args], stderr=subprocess.PIPE).decode("utf-8")


def changed_paths(env) -> set[str] | None:
    try:
        if env.get("GITHUB_ACTIONS") == "true":
            event = env["GITHUB_EVENT_NAME"]
            payload = json.loads(Path(env["GITHUB_EVENT_PATH"]).read_text())
            if event == "pull_request":
                base = payload["pull_request"]["base"]["sha"]
            elif event == "merge_group":
                base = payload["merge_group"]["base_sha"]
            elif event == "push":
                base = payload["before"]
            else:
                return None
            if not re.fullmatch("[0-9a-f]{40}", base):
                return None
            # Actions checks out the PR merge, the merge group or the pushed commit.
            git("merge-base", "--is-ancestor", base, "HEAD")
        else:
            base = git("merge-base", "origin/main", "HEAD").strip()
        # Include committed, staged, unstaged and untracked changes. Keep both sides of
        # renames and changes later reverted in the worktree. Preserve literal filenames.
        paths = set()
        for args in ((base, "HEAD"), ("--cached", "HEAD"), ()):
            paths.update(git("diff", "--no-renames", "--name-only", "-z", *args, "--").split("\0"))
        paths.update(git("ls-files", "-z", "--others", "--exclude-standard").split("\0"))
        return paths - {""}
    except (OSError, ValueError, KeyError, TypeError, subprocess.CalledProcessError):
        return None


def run(*args, **kwargs):
    subprocess.run(args, check=True, **kwargs)


def check_website():
    for args in (["ci"], ["run", "lint"], ["run", "typecheck"], ["test", "--", "--runInBand"],
                 ["run", "build"], ["run", "e2e"]):
        run("npm", *args, cwd="website", env=dict(os.environ, NEXT_PUBLIC_GOOGLE_ANALYTICS_ID="G-DOMOTEST01"))


def check(scope, paths=()):
    print(f"Check scope: {scope}", flush=True)
    if scope in ("full", *COMPONENTS):
        env = dict(os.environ, CHECK_COMPONENT="" if scope == "full" else scope, CHECK_FAIL_FAST="1")
        if os.getenv("GITHUB_ACTIONS") != "true" and (paths is None or any(map(website_input, paths))):
            check_website()
            # As in Actions the website was checked separately. Do not build it twice.
            env["CI"] = "true"
        run("tools/check-all.sh", env=env)
        return
    tests = ["tests/test_docs.py", "tests/test_catalog_content.py", "tests/test_agents_check.py",
             "tests/test_ci_scope.py"]
    if scope == "website":
        tests.extend(str(path) for path in sorted(Path("tests").glob("test_website*.py")))
        tests.extend(["tests/test_publish_release.py", "tests/test_indexnow.py"])
    if scope == "docs":
        tests.extend([
            "tests/test_release_preflight.py",
            "tests/test_ramka_render.py::test_settings_dashboard_is_documented",
            "tests/test_ramka_render.py::test_preview_dashboard_is_documented_and_its_card_is_a_resource",
        ])
    if scope == "agents":
        tests.append("tests/test_agent_workspace.py")
    run("uv", "run", "tools/agents_check.py")
    run("uv", "run", "pytest", "-q", *tests)
    run("uv", "run", "tools/catalog_check.py", "--strict")
    run("uv", "run", "tools/export_website.py", "--check")
    if scope == "website" and os.getenv("GITHUB_ACTIONS") != "true":
        check_website()
    print(f"partial checks passed ({scope})")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--plan", action="store_true", help="print the selected scope without running it")
    parser.add_argument("--full", action="store_true", help="select the full catalog and website checks locally")
    args = parser.parse_args()
    paths = None if args.full else changed_paths(os.environ)
    scope = classify(paths)
    if args.plan:
        print(scope)
    else:
        try:
            check(scope, paths)
            if os.getenv("GITHUB_ACTIONS") == "true":
                tree = git("rev-parse", "HEAD^{tree}").strip()
                with open(os.environ["GITHUB_OUTPUT"], "a") as output:
                    print(f"scope={scope}\ntree={tree}", file=output)
        except subprocess.CalledProcessError as error:
            sys.exit(error.returncode)
