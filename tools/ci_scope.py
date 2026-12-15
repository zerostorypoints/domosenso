"""Internal check selection shared by Actions and local contributors. Run from the catalog root."""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import sys

COMPONENTS = ("lights", "plants", "ramka")


def classify(paths: set[str]) -> str:
    # Only shorten checks for a homogeneous, known set of paths. A move includes both sides.
    if not paths or any("\n" in p or "\r" in p for p in paths):
        return "full"
    if all(p.startswith("website/") for p in paths):
        return "website"
    if all((p.startswith("docs/") and p.endswith(".md")) or
           (p.startswith("docs/design/") and p.endswith((".html", ".png", ".jpg", ".jpeg", ".webp"))) or
           re.fullmatch(r"components/[\w-]+/(README|UPGRADE)\.md", p) or
           p in {"README.md", "CONTRIBUTING.md"} for p in paths):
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


def select(env) -> str:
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
                return "full"
            if not re.fullmatch("[0-9a-f]{40}", base):
                return "full"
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
        return classify(paths - {""})
    except (OSError, ValueError, KeyError, TypeError, subprocess.CalledProcessError):
        return "full"


def run(*args, **kwargs):
    subprocess.run(args, check=True, **kwargs)


def check(scope):
    print(f"Check scope: {scope}", flush=True)
    if scope in ("full", *COMPONENTS):
        env = dict(os.environ, CHECK_COMPONENT="" if scope == "full" else scope, CHECK_FAIL_FAST="1")
        run("tools/check-all.sh", env=env)
        return
    tests = ["tests/test_docs.py", "tests/test_catalog_content.py", "tests/test_agents_check.py",
             "tests/test_ci_scope.py"]
    if scope == "website":
        tests.extend(str(path) for path in sorted(Path("tests").glob("test_website*.py")))
        tests.append("tests/test_publish_release.py")
    if scope == "docs":
        tests.append("tests/test_release_preflight.py")
    if scope == "agents":
        tests.append("tests/test_agent_workspace.py")
    run("uv", "run", "tools/agents_check.py")
    run("uv", "run", "pytest", "-q", *tests)
    run("uv", "run", "tools/catalog_check.py", "--strict")
    run("uv", "run", "tools/export_website.py", "--check")
    if scope == "website" and os.getenv("GITHUB_ACTIONS") != "true":
        for args in (["ci"], ["run", "lint"], ["run", "typecheck"], ["test", "--", "--runInBand"],
                     ["run", "build"], ["run", "e2e"]):
            run("npm", *args, cwd="website", env=dict(os.environ, NEXT_PUBLIC_GOOGLE_ANALYTICS_ID="G-DOMOTEST01"))
    print(f"partial checks passed ({scope})")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--plan", action="store_true", help="print the selected scope without running it")
    args = parser.parse_args()
    scope = select(os.environ)
    if args.plan:
        print(scope)
    else:
        try:
            check(scope)
            if os.getenv("GITHUB_ACTIONS") == "true":
                tree = git("rev-parse", "HEAD^{tree}").strip()
                with open(os.environ["GITHUB_OUTPUT"], "a") as output:
                    print(f"scope={scope}\ntree={tree}", file=output)
        except subprocess.CalledProcessError as error:
            sys.exit(error.returncode)
